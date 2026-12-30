/**
 * Baruga USY — Cloudflare Worker for Web Push Notifications (FCM HTTP v1 API)
 *
 * ZERO external dependencies (uses Web Crypto API built into Cloudflare Workers).
 * Keeps Firebase on the free Spark plan (NO Cloud Functions required).
 *
 * Supported endpoints:
 * - POST /send-class-notification   (verified lecturer/admin -> students of target class)
 * - POST /send-dm-notification      (verified chat participant -> other DM participant)
 * - POST /send-comment-notification (verified comment author -> post author or parent commenter)
 * - POST /delete-asset              (verified owner/admin -> deletes baruga_usy/* asset in Cloudinary)
 * (Likes/reactions intentionally stay in-app only to keep notifications quiet & quota-friendly.)
 *
 * Required Cloudflare Secrets / Env Vars:
 * - FIREBASE_SERVICE_ACCOUNT_JSON  (SECRET — full JSON contents of your Firebase service account key)
 * - FIREBASE_PROJECT_ID            (var — e.g. "gen-lang-client-0125110264")
 * - FIRESTORE_DATABASE_ID          (var — e.g. "ai-studio-532e3eb7-c80a-4d1d-98be-ece1e0968803")
 * - ALLOWED_ORIGINS                (var — comma-separated origins)
 * - ADMIN_EMAIL                    (var, optional — e.g. "suspended.future@gmail.com")
 * - CLOUDINARY_CLOUD_NAME          (var, optional for /delete-asset — e.g. "bz08ifae")
 * - CLOUDINARY_API_KEY             (var, optional for /delete-asset — from Cloudinary Settings -> API Keys)
 * - CLOUDINARY_API_SECRET          (SECRET, optional for /delete-asset — from Cloudinary Settings -> API Keys)
 */

const GOOGLE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';

let cachedJwks = null;
let cachedJwksExpiry = 0;
let cachedAccessToken = null;
let cachedAccessTokenExpiry = 0;

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(str.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function base64UrlEncode(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem) {
  const cleaned = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowOrigin =
    allowed.length === 0 ? origin || '*' : allowed.includes(origin) ? origin : allowed[0];

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(body, status, request, env) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders(request, env),
    },
  });
}

async function getGoogleJwks() {
  const now = Date.now();
  if (cachedJwks && now < cachedJwksExpiry) return cachedJwks;

  const res = await fetch(GOOGLE_JWKS_URL);
  if (!res.ok) throw new Error('Failed to fetch Google JWKS');
  const data = await res.json();
  cachedJwks = data.keys || [];
  cachedJwksExpiry = now + 3600_000;
  return cachedJwks;
}

async function verifyFirebaseIdToken(idToken, projectId) {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Invalid JWT format');
  const [headerB64, payloadB64, sigB64] = parts;

  const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerB64)));
  const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64)));
  const nowSec = Math.floor(Date.now() / 1000);

  if (header.alg !== 'RS256' || !header.kid) throw new Error('Unsupported JWT algorithm');
  if (payload.aud !== projectId) throw new Error('Invalid token audience');
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Invalid token issuer');
  }
  if (!payload.sub || typeof payload.sub !== 'string') throw new Error('Missing subject');
  if (!payload.exp || payload.exp < nowSec) throw new Error('Token expired');
  if (!payload.iat || payload.iat > nowSec + 300) throw new Error('Token issued in the future');
  if (payload.email_verified !== true) throw new Error('Email not verified');

  const keys = await getGoogleJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('Signing key not found');

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    base64UrlDecode(sigB64),
    new TextEncoder().encode(`${headerB64}.${payloadB64}`)
  );
  if (!valid) throw new Error('Invalid JWT signature');

  return payload;
}

async function getServiceAccountAccessToken(env) {
  const now = Date.now();
  if (cachedAccessToken && now < cachedAccessTokenExpiry) return cachedAccessToken;

  const raw = env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON secret is missing');
  const sa = JSON.parse(raw);

  const nowSec = Math.floor(now / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope:
        'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging',
      aud: OAUTH_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    privateKey,
    new TextEncoder().encode(`${header}.${claim}`)
  );
  const assertion = `${header}.${claim}.${base64UrlEncode(signature)}`;

  const res = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) {
    throw new Error(`OAuth token exchange failed (${res.status})`);
  }
  const data = await res.json();
  cachedAccessToken = data.access_token;
  cachedAccessTokenExpiry = now + (Number(data.expires_in || 3600) - 300) * 1000;
  return cachedAccessToken;
}

function getStringField(doc, name) {
  const field = doc?.fields?.[name];
  return typeof field?.stringValue === 'string' ? field.stringValue : '';
}

function getStringArrayField(doc, name) {
  const vals = doc?.fields?.[name]?.arrayValue?.values;
  if (!Array.isArray(vals)) return [];
  return vals.map((v) => (typeof v?.stringValue === 'string' ? v.stringValue : '')).filter(Boolean);
}

function isSafeId(id) {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

async function firestoreGet(baseUrl, path, accessToken) {
  const res = await fetch(`${baseUrl}/${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Firestore GET ${path} failed (${res.status})`);
  return res.json();
}

async function firestoreDelete(fullDocName, accessToken) {
  await fetch(`https://firestore.googleapis.com/v1/${fullDocName}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  }).catch(() => {});
}

async function queryTokens(dbBase, accessToken, filters, limitCount) {
  const where =
    filters.length === 1
      ? filters[0]
      : {
          compositeFilter: {
            op: 'AND',
            filters,
          },
        };
  const queryRes = await fetch(`${dbBase}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'fcm_tokens' }],
        where,
        limit: limitCount,
      },
    }),
  });
  if (!queryRes.ok) {
    throw new Error(`Firestore runQuery failed (${queryRes.status})`);
  }
  const rows = await queryRes.json();
  return (Array.isArray(rows) ? rows : []).map((r) => r.document).filter(Boolean);
}

async function sendFcmToDocs({ projectId, accessToken, targetDocs, title, body, data, tag }) {
  const fcmEndpoint = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;
  let sent = 0;
  let failed = 0;
  const seenTokens = new Set();

  await Promise.all(
    targetDocs.map(async (docObj) => {
      const token = getStringField(docObj, 'token');
      if (!token || seenTokens.has(token)) return;
      seenTokens.add(token);

      const res = await fetch(fcmEndpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token,
            notification: {
              title,
              body,
            },
            data: {
              title,
              body,
              url: '/',
              tag,
              ...data,
            },
            webpush: {
              fcm_options: {
                link: '/',
              },
            },
          },
        }),
      });

      if (res.ok) {
        sent++;
      } else {
        failed++;
        const errText = await res.text().catch(() => '');
        if (res.status === 404 || errText.includes('UNREGISTERED')) {
          await firestoreDelete(docObj.name, accessToken);
        }
      }
    })
  );

  return { sent, failed, matched: seenTokens.size };
}

function extractCloudinaryAsset(urlStr, cloudName) {
  if (!urlStr || typeof urlStr !== 'string' || !cloudName) return null;
  const trimmed = urlStr.trim();
  if (trimmed.includes('..') || trimmed.includes('?') || trimmed.includes('#')) return null;

  const escapedCloud = cloudName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = trimmed.match(
    new RegExp(`^https://res\\.cloudinary\\.com/${escapedCloud}/(image|raw)/upload/(.+)$`)
  );
  if (!match) return null;

  const resourceType = match[1];
  let rest = match[2];

  // Drop leading transformation segments until we hit a version segment (v123/) or baruga_usy/
  const folderIdx = rest.indexOf('baruga_usy/');
  if (folderIdx < 0) return null;
  rest = rest.slice(folderIdx);

  // Strip extension for image assets; keep raw filename intact
  const publicId =
    resourceType === 'image' ? rest.replace(/\.[a-zA-Z0-9]+$/, '') : rest;

  if (!publicId.startsWith('baruga_usy/') || !/^[a-zA-Z0-9_\-./]+$/.test(publicId)) {
    return null;
  }
  return { resourceType, publicId };
}

async function sha1Hex(input) {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function destroyCloudinaryAsset({ cloudName, apiKey, apiSecret, resourceType, publicId }) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signaturePayload = `invalidate=true&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
  const signature = await sha1Hex(signaturePayload);

  const form = new URLSearchParams({
    public_id: publicId,
    timestamp,
    api_key: apiKey,
    signature,
    invalidate: 'true',
  });

  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/destroy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok && (data.result === 'ok' || data.result === 'not found'), result: data.result || '', status: res.status };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    const url = new URL(request.url);
    const allowedPaths = new Set([
      '/send-class-notification',
      '/send-dm-notification',
      '/send-comment-notification',
      '/delete-asset',
    ]);
    if (request.method !== 'POST' || !allowedPaths.has(url.pathname)) {
      return jsonResponse({ error: 'Not found' }, 404, request, env);
    }

    const origin = request.headers.get('Origin') || '';
    const allowedOrigins = String(env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowedOrigins.length > 0 && origin && !allowedOrigins.includes(origin)) {
      return jsonResponse({ error: 'Origin not allowed' }, 403, request, env);
    }

    const authHeader = request.headers.get('Authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken) {
      return jsonResponse({ error: 'Missing Authorization Bearer token' }, 401, request, env);
    }

    const projectId = String(env.FIREBASE_PROJECT_ID || '').trim();
    const databaseId = String(env.FIRESTORE_DATABASE_ID || '(default)').trim();
    if (!projectId) {
      return jsonResponse({ error: 'Worker missing FIREBASE_PROJECT_ID' }, 500, request, env);
    }

    try {
      // 1. Verify Firebase ID token cryptographically against Google's public JWKS
      const decoded = await verifyFirebaseIdToken(idToken, projectId);
      const uid = decoded.sub;

      // 2. Get short-lived OAuth2 token from Cloudflare Secret service account
      const accessToken = await getServiceAccountAccessToken(env);
      const dbBase = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents`;

      // 3. Load caller profile from Firestore to enforce role & verification server-side
      const userDoc = await firestoreGet(dbBase, `users/${uid}`, accessToken);
      if (!userDoc) {
        return jsonResponse({ error: 'Profil pengguna tidak ditemukan' }, 403, request, env);
      }
      const role = getStringField(userDoc, 'role');
      const verificationStatus = getStringField(userDoc, 'verificationStatus');
      const displayName = getStringField(userDoc, 'displayName') || 'Civitas USY';
      const isAdminEmail =
        env.ADMIN_EMAIL && String(decoded.email || '').toLowerCase() === env.ADMIN_EMAIL.toLowerCase();
      const isVerified = isAdminEmail || verificationStatus === 'verified';

      if (!isVerified) {
        return jsonResponse({ error: 'Akun belum terverifikasi.' }, 403, request, env);
      }

      const body = await request.json();

      // -------------------------------------------------------------
      // ROUTE A: Class schedule created or updated (lecturer/admin)
      // -------------------------------------------------------------
      if (url.pathname === '/send-class-notification') {
        const isAllowedSender = isAdminEmail || role === 'dosen' || role === 'admin';
        if (!isAllowedSender) {
          return jsonResponse(
            { error: 'Hanya dosen terverifikasi yang dapat mengirim notifikasi jadwal.' },
            403,
            request,
            env
          );
        }

        const action = body.action === 'updated' ? 'updated' : 'created';
        const courseId = String(body.courseId || '').slice(0, 128);
        const courseName = String(body.courseName || '').trim().slice(0, 80);
        const studyProgram = String(body.studyProgram || '').trim().slice(0, 100);
        const batchYear = String(body.batchYear || '').trim().slice(0, 10);
        const classGroup = String(body.classGroup || 'Semua').trim().slice(0, 20);
        const day = String(body.day || '').trim().slice(0, 20);
        const startTime = String(body.startTime || '').trim().slice(0, 10);
        const endTime = String(body.endTime || '').trim().slice(0, 10);
        const room = String(body.room || '').trim().slice(0, 40);

        if (!courseName || !studyProgram || !batchYear) {
          return jsonResponse({ error: 'Data mata kuliah/kelas tidak lengkap.' }, 400, request, env);
        }

        const docs = await queryTokens(
          dbBase,
          accessToken,
          [
            {
              fieldFilter: {
                field: { fieldPath: 'role' },
                op: 'EQUAL',
                value: { stringValue: 'mahasiswa' },
              },
            },
            {
              fieldFilter: {
                field: { fieldPath: 'studyProgram' },
                op: 'EQUAL',
                value: { stringValue: studyProgram },
              },
            },
            {
              fieldFilter: {
                field: { fieldPath: 'batchYear' },
                op: 'EQUAL',
                value: { stringValue: batchYear },
              },
            },
          ],
          500
        );

        const targetDocs = docs.filter((d) => {
          if (classGroup === 'Semua') return true;
          const cg = getStringField(d, 'classGroup');
          return !cg || cg === classGroup;
        });

        const title =
          action === 'updated' ? `Perubahan Jadwal: ${courseName}` : `Jadwal Baru: ${courseName}`;
        const notifBody = `${day}, ${startTime}–${endTime}${room ? ` · ${room}` : ''} (${displayName})`;

        const result = await sendFcmToDocs({
          projectId,
          accessToken,
          targetDocs,
          title,
          body: notifBody,
          tag: courseId || 'baruga-class-schedule',
          data: { tab: 'akademik', courseId, action },
        });
        return jsonResponse(result, 200, request, env);
      }

      // -------------------------------------------------------------
      // ROUTE B: Direct message notification (1 recipient, ~1-2 reads)
      // -------------------------------------------------------------
      if (url.pathname === '/send-dm-notification') {
        const chatId = String(body.chatId || '').trim();
        const recipientId = String(body.recipientId || '').trim();
        const text = String(body.text || '').trim().slice(0, 140);

        if (!isSafeId(chatId) || !isSafeId(recipientId) || recipientId === uid) {
          return jsonResponse({ error: 'Data pesan tidak valid.' }, 400, request, env);
        }

        // Verify caller & recipient actually belong to this DM chat
        const chatDoc = await firestoreGet(dbBase, `chats/${chatId}`, accessToken);
        if (!chatDoc) {
          return jsonResponse({ error: 'Ruang pesan tidak ditemukan.' }, 404, request, env);
        }
        const participants = getStringArrayField(chatDoc, 'participantIds');
        if (!participants.includes(uid) || !participants.includes(recipientId)) {
          return jsonResponse({ error: 'Akses ke ruang pesan ditolak.' }, 403, request, env);
        }

        const targetDocs = await queryTokens(
          dbBase,
          accessToken,
          [
            {
              fieldFilter: {
                field: { fieldPath: 'uid' },
                op: 'EQUAL',
                value: { stringValue: recipientId },
              },
            },
          ],
          5
        );

        const result = await sendFcmToDocs({
          projectId,
          accessToken,
          targetDocs,
          title: `Pesan dari ${displayName}`,
          body: text || '📷 Mengirim gambar',
          tag: `dm_${chatId}`,
          data: { tab: 'pesan', chatId },
        });
        return jsonResponse(result, 200, request, env);
      }

      // -------------------------------------------------------------
      // ROUTE D: Delete a Cloudinary asset owned by caller (or admin)
      // -------------------------------------------------------------
      if (url.pathname === '/delete-asset') {
        const cloudName = String(env.CLOUDINARY_CLOUD_NAME || '').trim();
        const apiKey = String(env.CLOUDINARY_API_KEY || '').trim();
        const apiSecret = String(env.CLOUDINARY_API_SECRET || '').trim();
        if (!cloudName || !apiKey || !apiSecret) {
          return jsonResponse(
            { ok: false, error: 'Cloudinary cleanup secrets belum diatur di Worker.' },
            501,
            request,
            env
          );
        }

        const imageUrl = String(body.imageUrl || '').trim();
        const kind = String(body.kind || '').trim();
        const targetId = String(body.targetId || '').trim();
        const messageId = String(body.messageId || '').trim();

        const asset = extractCloudinaryAsset(imageUrl, cloudName);
        if (!asset) {
          return jsonResponse({ ok: false, error: 'URL aset Cloudinary tidak valid.' }, 400, request, env);
        }

        const isAdminCaller = isAdminEmail || role === 'admin';
        let authorized = isAdminCaller;

        if (!authorized && kind === 'post' && isSafeId(targetId)) {
          const postDoc = await firestoreGet(dbBase, `posts/${targetId}`, accessToken);
          const storedAsset = extractCloudinaryAsset(getStringField(postDoc, 'imageUrl'), cloudName);
          if (postDoc && getStringField(postDoc, 'authorId') === uid && storedAsset?.publicId === asset.publicId) {
            authorized = true;
          }
        } else if (!authorized && (kind === 'avatar' || kind === 'banner') && targetId === uid) {
          const fieldName = kind === 'avatar' ? 'photoUrl' : 'bannerUrl';
          const storedAsset = extractCloudinaryAsset(getStringField(userDoc, fieldName), cloudName);
          if (storedAsset?.publicId === asset.publicId) {
            authorized = true;
          }
        } else if (!authorized && kind === 'chat_avatar' && isSafeId(targetId)) {
          const chatDoc = await firestoreGet(dbBase, `chats/${targetId}`, accessToken);
          const storedAsset = extractCloudinaryAsset(getStringField(chatDoc, 'photoUrl'), cloudName);
          if (
            chatDoc &&
            getStringField(chatDoc, 'type') === 'group' &&
            getStringField(chatDoc, 'creatorId') === uid &&
            storedAsset?.publicId === asset.publicId
          ) {
            authorized = true;
          }
        } else if (!authorized && kind === 'chat_message' && isSafeId(targetId) && isSafeId(messageId)) {
          const [chatDoc, msgDoc] = await Promise.all([
            firestoreGet(dbBase, `chats/${targetId}`, accessToken),
            firestoreGet(dbBase, `chats/${targetId}/messages/${messageId}`, accessToken),
          ]);
          const participants = getStringArrayField(chatDoc, 'participantIds');
          const hiddenBy = getStringArrayField(chatDoc, 'hiddenBy');
          const storedAsset = extractCloudinaryAsset(getStringField(msgDoc, 'imageUrl'), cloudName);
          const canDeleteMsg =
            msgDoc &&
            chatDoc &&
            participants.includes(uid) &&
            (getStringField(msgDoc, 'senderId') === uid ||
              (getStringField(chatDoc, 'type') === 'dm' && hiddenBy.length >= 1) ||
              (getStringField(chatDoc, 'type') === 'group' && getStringField(chatDoc, 'creatorId') === uid));
          if (canDeleteMsg && storedAsset?.publicId === asset.publicId) {
            authorized = true;
          }
        }

        if (!authorized) {
          return jsonResponse({ ok: false, error: 'Tidak diizinkan menghapus aset ini.' }, 403, request, env);
        }

        const destroyRes = await destroyCloudinaryAsset({
          cloudName,
          apiKey,
          apiSecret,
          resourceType: asset.resourceType,
          publicId: asset.publicId,
        });
        return jsonResponse(
          { ok: destroyRes.ok, result: destroyRes.result, publicId: asset.publicId },
          destroyRes.ok ? 200 : 502,
          request,
          env
        );
      }

      // -------------------------------------------------------------
      // ROUTE C: Comment / reply notification (1 recipient, ~1-2 reads)
      // -------------------------------------------------------------
      const postId = String(body.postId || '').trim();
      const commentId = String(body.commentId || '').trim();
      const recipientId = String(body.recipientId || '').trim();
      const text = String(body.text || '').trim().slice(0, 140);
      const isReply = body.isReply === true;

      if (!isSafeId(postId) || !isSafeId(commentId) || !isSafeId(recipientId) || recipientId === uid) {
        return jsonResponse({ error: 'Data komentar tidak valid.' }, 400, request, env);
      }

      // Anti-spoof: confirm caller really authored this comment in Firestore
      const commentDoc = await firestoreGet(
        dbBase,
        `posts/${postId}/comments/${commentId}`,
        accessToken
      );
      if (!commentDoc || getStringField(commentDoc, 'authorId') !== uid) {
        return jsonResponse({ error: 'Komentar tidak ditemukan atau bukan milik Anda.' }, 403, request, env);
      }

      const targetDocs = await queryTokens(
        dbBase,
        accessToken,
        [
          {
            fieldFilter: {
              field: { fieldPath: 'uid' },
              op: 'EQUAL',
              value: { stringValue: recipientId },
            },
          },
        ],
        5
      );

      const title = isReply
        ? `${displayName} membalas komentar Anda`
        : `${displayName} mengomentari kiriman Anda`;

      const result = await sendFcmToDocs({
        projectId,
        accessToken,
        targetDocs,
        title,
        body: text || 'Buka kiriman untuk melihat komentar.',
        tag: `cmt_${postId}`,
        data: { tab: 'beranda', postId, commentId },
      });
      return jsonResponse(result, 200, request, env);
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Internal worker error' },
        500,
        request,
        env
      );
    }
  },
};
