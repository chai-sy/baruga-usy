export interface LecturerPreset {
  id: string;
  displayName: string;
  studyProgram: string;
  staffUnit: string;
  nimNidn: string;
  photoUrl: string;
}

/**
 * Predefined USY lecturer profiles extracted from official campus directory PDF.
 * Strictly excludes sensitive PII (email, phone, home address, NPWP, birth date/place).
 */
export const DEFAULT_USY_LECTURERS: LecturerPreset[] = [
  {
    "id": "pre_dosen_dr_adis_nevi_yuliani_s_h_m_h",
    "displayName": "Dr. Adis Nevi Yuliani, S.H., M.H.",
    "studyProgram": "Hukum (S1)",
    "staffUnit": "Ketua Program Studi S1 Hukum",
    "nimNidn": "9054769670230273",
    "photoUrl": "https://i.ibb.co.com/Swq93ByC/ADIS-NEVI-YULIANI-4x6.png"
  },
  {
    "id": "pre_dosen_dr_aditya_putra_s_ip_m_i_kom",
    "displayName": "Dr. Aditya Putra, S.IP., M.I.Kom.",
    "studyProgram": "Desain Komunikasi Visual (S1)",
    "staffUnit": "",
    "nimNidn": "3460761662130183",
    "photoUrl": "https://i.ibb.co.com/9FZKXF8/ADITYA-PUTRA-4x6.png"
  },
  {
    "id": "pre_dosen_a_evi_elvira_adnan_s_sos_m_i_kom",
    "displayName": "A. Evi Elvira Adnan, S.Sos., M.I.Kom.",
    "studyProgram": "Desain Komunikasi Visual (S1)",
    "staffUnit": "",
    "nimNidn": "4260767668230273",
    "photoUrl": "https://i.ibb.co.com/PG7GS251/A-EVI-ELVIRA-ADNAN-4x6.png"
  },
  {
    "id": "pre_dosen_ambo_uleng_s_e_m_m",
    "displayName": "Ambo Uleng, S.E., M.M.",
    "studyProgram": "Manajemen (S1)",
    "staffUnit": "Ketua Program Studi S1 Manajemen",
    "nimNidn": "4757774675130242",
    "photoUrl": "https://i.ibb.co.com/DHFBFSZC/AMBO-ULENG-4x6.png"
  },
  {
    "id": "pre_dosen_andi_kurnia_sari_kadir_s_si_m_si",
    "displayName": "Andi Kurnia Sari Kadir, S.Si., M.Si.",
    "studyProgram": "Kimia (S1)",
    "staffUnit": "",
    "nimNidn": "7948777678230112",
    "photoUrl": "https://i.ibb.co.com/cKK87pL3/ANDI-KURNIA-SARI-KADIR-4x6.png"
  },
  {
    "id": "pre_dosen_andriani_s_st_m_kes",
    "displayName": "Andriani, S.ST., M.Kes.",
    "studyProgram": "Kebidanan (DIII)",
    "staffUnit": "Kepala Lembaga Penjaminan Mutu",
    "nimNidn": "6533767668230362",
    "photoUrl": "https://i.ibb.co.com/xKrbcF07/ANDRIANI-4x6.png"
  },
  {
    "id": "pre_dosen_andriani_usman_s_si_m_si",
    "displayName": "Andriani Usman, S.Si., M.Si.",
    "studyProgram": "Teknik Lingkungan (S1)",
    "staffUnit": "",
    "nimNidn": "8640774675230232",
    "photoUrl": "https://i.ibb.co.com/XrJn1NYL/ANDRIANI-USMAN-4x6.png"
  },
  {
    "id": "pre_dosen_hj_anita_rahmiati_s_ip_m_si",
    "displayName": "Hj. Anita Rahmiati, S.IP., M.Si.",
    "studyProgram": "Kebidanan (DIII)",
    "staffUnit": "",
    "nimNidn": "2133757658230153",
    "photoUrl": ""
  },
  {
    "id": "pre_dosen_ansyaruddin_s_i_kom_m_a_p",
    "displayName": "Ansyaruddin, S.I.Kom., M.A.P.",
    "studyProgram": "Desain Komunikasi Visual (S1)",
    "staffUnit": "",
    "nimNidn": "6535761663110062",
    "photoUrl": "https://i.ibb.co.com/JwkHXRrs/ANSYARUDDIN-4x6.png"
  },
  {
    "id": "pre_dosen_arini_asriyani_s_h_m_h",
    "displayName": "Arini Asriyani, S.H., M.H.",
    "studyProgram": "Hukum (S1)",
    "staffUnit": "",
    "nimNidn": "1155771672230303",
    "photoUrl": "https://i.ibb.co.com/jvtL8QwL/ARINI-ASRIYANI-4x6.png"
  },
  {
    "id": "pre_dosen_asmarani_harma_s_s_s_k_m_m_kes",
    "displayName": "Asmarani Harma, S.S., S.K.M., M.Kes.",
    "studyProgram": "Administrasi Kesehatan (S1)",
    "staffUnit": "",
    "nimNidn": "3143773674230253",
    "photoUrl": "https://i.ibb.co.com/359kBTsQ/ASMARANI-HARMA-4x6.png"
  },
  {
    "id": "pre_dosen_asrawan_s_e_m_m",
    "displayName": "Asrawan, S.E., M.M.",
    "studyProgram": "Manajemen (S1)",
    "staffUnit": "",
    "nimNidn": "7737773674130272",
    "photoUrl": "https://i.ibb.co.com/RGpMFJvT/ASRAWAN-4x6.png"
  },
  {
    "id": "pre_dosen_asriani_bahar_s_kep_ns_m_kes",
    "displayName": "Asriani Bahar, S.Kep., Ns., M.Kes.",
    "studyProgram": "Keperawatan (DIII)",
    "staffUnit": "",
    "nimNidn": "0145765666230243",
    "photoUrl": "https://i.ibb.co.com/JRsrctk7/ASRIANI-BAHAR-4x6.png"
  },
  {
    "id": "pre_dosen_asrul_muarif_s_pd_m_pd",
    "displayName": "Asrul Muarif, S.Pd., M.Pd.",
    "studyProgram": "Keperawatan (DIII)",
    "staffUnit": "",
    "nimNidn": "1534768669130482",
    "photoUrl": "https://i.ibb.co.com/4n8yzC5f/ASRUL-MUARIF-4x6.png"
  },
  {
    "id": "pre_dosen_awaluddin_s_e_m_m",
    "displayName": "Awaluddin, S.E., M.M.",
    "studyProgram": "Manajemen (S1)",
    "staffUnit": "",
    "nimNidn": "0637773674130252",
    "photoUrl": "https://i.ibb.co.com/6JsgvgGj/AWALUDDIN-4x6.png"
  },
  {
    "id": "pre_dosen_ayu_chairunnisa_s_h_m_h",
    "displayName": "Ayu Chairunnisa, S.H., M.H.",
    "studyProgram": "Hukum (S1)",
    "staffUnit": "",
    "nimNidn": "8045771672230293",
    "photoUrl": "https://i.ibb.co.com/23hknMPK/AYU-CHAIRUN-NISA-4x6.png"
  },
  {
    "id": "pre_dosen_azmalaeni_rifkah_ansyarif_s_si_m_si",
    "displayName": "Azmalaeni Rifkah Ansyarif, S.Si., M.Si.",
    "studyProgram": "Kimia (S1)",
    "staffUnit": "",
    "nimNidn": "2350774675230183",
    "photoUrl": "https://i.ibb.co.com/YF31ngYG/AZMALAENI-RIFKAH-ANSYARIF-4x6.png"
  },
  {
    "id": "pre_dosen_chandra_putra_puspita_s_e_m_m",
    "displayName": "Chandra Putra Puspita, S.E., M.M.",
    "studyProgram": "Manajemen (S1)",
    "staffUnit": "",
    "nimNidn": "3943769670130302",
    "photoUrl": "https://i.ibb.co.com/MDrysNW5/CHANDRA-PUTRA-PUSPITA-4x6.png"
  },
  {
    "id": "pre_dosen_desy_nurhasanah_sari_s_si_m_si",
    "displayName": "Desy Nurhasanah Sari, S.Si., M.Si.",
    "studyProgram": "Kimia (S1)",
    "staffUnit": "",
    "nimNidn": "7543774675230193",
    "photoUrl": "https://i.ibb.co.com/Mxr0LMRj/DESY-NURHASANAH-SARI-4x6.png"
  },
  {
    "id": "pre_dosen_didin_wahyudi_s_pd_m_pd",
    "displayName": "Didin Wahyudi, S.Pd., M.Pd.",
    "studyProgram": "Keperawatan (DIII)",
    "staffUnit": "",
    "nimNidn": "1436768669130312",
    "photoUrl": "https://i.ibb.co.com/Xr9qp1HT/DIDIN-WAHYUDI-4x6.png"
  },
  {
    "id": "pre_dosen_djulya_eka_pusvita_s_h_m_h_m_kn",
    "displayName": "Djulya Eka Pusvita, S.H., M.H., M.Kn.",
    "studyProgram": "Hukum (S1)",
    "staffUnit": "",
    "nimNidn": "8054771672230283",
    "photoUrl": "https://i.ibb.co.com/HTqtF0fS/DJULYA-EKA-PUSVITA-4x6.png"
  },
  {
    "id": "pre_dosen_fanny_dewi_sartika_s_kep_ns_m_kep_m_kes",
    "displayName": "Fanny Dewi Sartika, S.Kep., Ns., M.Kep., M.Kes.",
    "studyProgram": "Keperawatan (DIII)",
    "staffUnit": "Ketua Program Studi D3 Keperawatan",
    "nimNidn": "7641768669230272",
    "photoUrl": "https://i.ibb.co.com/d44rJxLn/FANNY-DEWI-SARTIKA-4x6.png"
  },
  {
    "id": "pre_dosen_firdayanti_s_kes_m_km",
    "displayName": "Firdayanti, S.Kes., M.KM.",
    "studyProgram": "Administrasi Kesehatan (S1)",
    "staffUnit": "",
    "nimNidn": "4035777678230163",
    "photoUrl": "https://i.ibb.co.com/TFHzXgT/FIRDAYANTI-4x6.png"
  },
  {
    "id": "pre_dosen_gunawang_s_h_m_h",
    "displayName": "Gunawang, S.H., M.H.",
    "studyProgram": "Hukum (S1)",
    "staffUnit": "",
    "nimNidn": "8356767668130263",
    "photoUrl": ""
  },
  {
    "id": "pre_dosen_hardi_s_k_m_m_kes",
    "displayName": "Hardi, S.K.M., M.Kes.",
    "studyProgram": "Administrasi Kesehatan (S1)",
    "staffUnit": "",
    "nimNidn": "9337768669130383",
    "photoUrl": "https://i.ibb.co.com/TDv46GLD/HARDI-4x6.png"
  },
  {
    "id": "pre_dosen_hasrawati_bahar_s_si_m_pd",
    "displayName": "Hasrawati Bahar, S.Si., M.Pd.",
    "studyProgram": "Kimia (S1)",
    "staffUnit": "Ketua Program Studi S1 Kimia",
    "nimNidn": "8536765666230262",
    "photoUrl": "https://i.ibb.co.com/sJ1fqM14/HASRAWATI-BAHAR-4x6.png"
  },
  {
    "id": "pre_dosen_hasriwana_s_e_m_m",
    "displayName": "Hasriwana, S.E., M.M.",
    "studyProgram": "Manajemen (S1)",
    "staffUnit": "",
    "nimNidn": "8160774675230243",
    "photoUrl": "https://i.ibb.co.com/5hn70ZPw/HASRIWANA-4x6.png"
  },
  {
    "id": "pre_dosen_hj_hijrawati_s_st_m_keb",
    "displayName": "Hj. Hijrawati, S.ST., M.Keb.",
    "studyProgram": "Kebidanan (DIII)",
    "staffUnit": "",
    "nimNidn": "3639770671230292",
    "photoUrl": "https://i.ibb.co.com/WvSSM317/HIJRAWATI-4x6.png"
  },
  {
    "id": "pre_dosen_isnaeny_s_st_m_kes",
    "displayName": "Isnaeny, S.ST., M.Kes.",
    "studyProgram": "Kebidanan (DIII)",
    "staffUnit": "Ketua Program Studi D3 Kebidanan",
    "nimNidn": "2142768669231093",
    "photoUrl": "https://i.ibb.co.com/XrVhqGYZ/ISNAENY-4x6.png"
  },
  {
    "id": "pre_dosen_dr_kahar_s_e_m_m",
    "displayName": "Dr. Kahar, S.E., M.M.",
    "studyProgram": "Manajemen (S1)",
    "staffUnit": "",
    "nimNidn": "9733769670130332",
    "photoUrl": "https://i.ibb.co.com/B5vmYcBx/KAHAR-MUZAKKAR-4x6.png"
  },
  {
    "id": "pre_dosen_kasmawati_s_kep_ns_m_kes",
    "displayName": "Kasmawati, S.Kep., Ns., M.Kes.",
    "studyProgram": "Keperawatan (DIII)",
    "staffUnit": "",
    "nimNidn": "6844741642230122",
    "photoUrl": "https://i.ibb.co.com/9m8R4jPv/KASMAWATI-4x6.png"
  },
  {
    "id": "pre_dosen_liya_saputri_s_e_m_m",
    "displayName": "Liya Saputri, S.E., M.M.",
    "studyProgram": "Manajemen (S1)",
    "staffUnit": "",
    "nimNidn": "3834777678230082",
    "photoUrl": "https://i.ibb.co.com/Nwvy8v4/LIYA-SAPUTRI-4x6.png"
  },
  {
    "id": "pre_dosen_muhammad_mansyur_s_kom_m_i_kom",
    "displayName": "Muhammad Mansyur, S.Kom., M.I.Kom.",
    "studyProgram": "Desain Komunikasi Visual (S1)",
    "staffUnit": "Ketua Program Studi S1 Desain Komunikasi Visual",
    "nimNidn": "2249757658130163",
    "photoUrl": "https://i.ibb.co.com/0yQ0L8Kv/MUHAMMAD-MANSYUR-4x6.png"
  },
  {
    "id": "pre_dosen_muhammad_munsir_s_h_i",
    "displayName": "Muhammad Munsir, S.H.I.",
    "studyProgram": "Desain Komunikasi Visual (S1)",
    "staffUnit": "",
    "nimNidn": "5947764665137032",
    "photoUrl": ""
  },
  {
    "id": "pre_dosen_muhammad_zaid_syahid_s_pd_m_pd",
    "displayName": "Muhammad Zaid Syahid, S.Pd., M.Pd.",
    "studyProgram": "Keperawatan (DIII)",
    "staffUnit": "",
    "nimNidn": "3653765666130262",
    "photoUrl": "https://i.ibb.co.com/yBc32MND/MUHAMMAD-ZAID-SYAHID-4x6.png"
  },
  {
    "id": "pre_dosen_muh_nuryadi_n_s_kep_ns_m_kes",
    "displayName": "Muh. Nuryadi N., S.Kep., Ns., M.Kes.",
    "studyProgram": "Administrasi Kesehatan (S1)",
    "staffUnit": "",
    "nimNidn": "1136763664130303",
    "photoUrl": ""
  },
  {
    "id": "pre_dosen_murdiono_s_h_m_h",
    "displayName": "Murdiono, S.H., M.H.",
    "studyProgram": "Hukum (S1)",
    "staffUnit": "",
    "nimNidn": "6662769670130302",
    "photoUrl": "https://i.ibb.co.com/4g4B03qn/MURDIONO-4x6.png"
  },
  {
    "id": "pre_dosen_mutmainnah_latief_s_k_m_m_tr_adm_kes",
    "displayName": "Mutmainnah Latief, S.K.M., M.Tr.Adm.Kes.",
    "studyProgram": "Administrasi Kesehatan (S1)",
    "staffUnit": "",
    "nimNidn": "5461769670230242",
    "photoUrl": "https://i.ibb.co.com/d4NXBF12/MUTMAINNAH-LATIEF-4x6.png"
  },
  {
    "id": "pre_dosen_nahlah_mustafa_kamal_s_t_m_t",
    "displayName": "Nahlah Mustafa Kamal, S.T., M.T.",
    "studyProgram": "Teknik Lingkungan (S1)",
    "staffUnit": "Ketua Program Studi S1 Teknik Lingkungan",
    "nimNidn": "2135770671230343",
    "photoUrl": ""
  },
  {
    "id": "pre_dosen_nuraeni_s_si_m_si",
    "displayName": "Nuraeni, S.Si., M.Si.",
    "studyProgram": "Kimia (S1)",
    "staffUnit": "",
    "nimNidn": "6762773674230232",
    "photoUrl": "https://i.ibb.co.com/ZRSsfDBD/NUR-AENI-4x6.png"
  },
  {
    "id": "pre_dosen_nur_hanifah_firdaus",
    "displayName": "Nur Hanifah Firdaus",
    "studyProgram": "Keperawatan (DIII)",
    "staffUnit": "",
    "nimNidn": "9909926668",
    "photoUrl": ""
  },
  {
    "id": "pre_dosen_nurhijrani_s_kep_m_kes",
    "displayName": "Nurhijrani, S.Kep., M.Kes.",
    "studyProgram": "Keperawatan (DIII)",
    "staffUnit": "Kepala Pusat Data dan Teknologi Informasi",
    "nimNidn": "9951768669230252",
    "photoUrl": "https://i.ibb.co.com/8nvXS3Xy/NURHIJRANI-4x6.png"
  },
  {
    "id": "pre_dosen_dr_nururrahmah_hammado_s_si_m_si",
    "displayName": "Dr. Nururrahmah Hammado, S.Si., M.Si.",
    "studyProgram": "Teknik Lingkungan (S1)",
    "staffUnit": "Kepala Lembaga Penelitian dan Pengabdian Masyarakat",
    "nimNidn": "3841756657230112",
    "photoUrl": "https://i.ibb.co.com/8Lx1yXkm/NURURRAHMAH-HAMMADO-4x6.png"
  },
  {
    "id": "pre_dosen_rachmad_bambang_s_t_m_m",
    "displayName": "Rachmad Bambang, S.T., M.M.",
    "studyProgram": "Manajemen (S1)",
    "staffUnit": "",
    "nimNidn": "3648771672130332",
    "photoUrl": "https://i.ibb.co.com/6RJn4tbj/RACHMAD-BAMBANG-4x6.png"
  },
  {
    "id": "pre_dosen_rasmi_s_e_m_m",
    "displayName": "Rasmi, S.E., M.M.",
    "studyProgram": "Manajemen (S1)",
    "staffUnit": "",
    "nimNidn": "7149771672230443",
    "photoUrl": ""
  },
  {
    "id": "pre_dosen_rezki_nurramadhani_d_ds_m_sn",
    "displayName": "Rezki Nurramadhani, D.Ds., M.Sn.",
    "studyProgram": "Desain Komunikasi Visual (S1)",
    "staffUnit": "",
    "nimNidn": "5536775676230202",
    "photoUrl": ""
  },
  {
    "id": "pre_dosen_bd_rika_s_st_m_keb",
    "displayName": "Bd. Rika, S.ST., M.Keb.",
    "studyProgram": "Kebidanan (DIII)",
    "staffUnit": "",
    "nimNidn": "0859770671230322",
    "photoUrl": "https://i.ibb.co.com/nq9YhVFt/RIKA-4x6.png"
  },
  {
    "id": "pre_dosen_rintoh_s_ip_m_si",
    "displayName": "Rintoh, S.IP., M.Si.",
    "studyProgram": "Desain Komunikasi Visual (S1)",
    "staffUnit": "Kepala Lembaga Halal",
    "nimNidn": "2439769670130312",
    "photoUrl": "https://i.ibb.co.com/pBxz1y44/RINTOH-4x6.png"
  },
  {
    "id": "pre_dosen_risnawati_r",
    "displayName": "Risnawati R",
    "studyProgram": "Keperawatan (DIII)",
    "staffUnit": "",
    "nimNidn": "0929068801",
    "photoUrl": "https://i.ibb.co.com/kVc3wLCw/RISNAWATI-RAMLI-4x6.png"
  },
  {
    "id": "pre_dosen_rudi_salam_s_kep_ns_m_kep",
    "displayName": "Rudi Salam, S.Kep., Ns., M.Kep.",
    "studyProgram": "Keperawatan (DIII)",
    "staffUnit": "Wakil Rektor III",
    "nimNidn": "9240762663130203",
    "photoUrl": "https://i.ibb.co.com/rf6HH5yc/RUDI-SALAM-4x6.png"
  },
  {
    "id": "pre_dosen_sartika_s_kep_ns_m_kes",
    "displayName": "Sartika, S.Kep., Ns., M.Kes.",
    "studyProgram": "Keperawatan (DIII)",
    "staffUnit": "Wakil Rektor I",
    "nimNidn": "2333765666231083",
    "photoUrl": "https://i.ibb.co.com/d0vCMqc7/SARTIKA-4x6.png"
  },
  {
    "id": "pre_dosen_satria_perdana_s_k_m_m_kes",
    "displayName": "Satria Perdana, S.K.M., M.Kes.",
    "studyProgram": "Administrasi Kesehatan (S1)",
    "staffUnit": "Ketua Program Studi S1 Administrasi Kesehatan",
    "nimNidn": "2534768669230482",
    "photoUrl": "https://i.ibb.co.com/B5rnL9tj/SATRIA-PERDANA-4x6.png"
  },
  {
    "id": "pre_dosen_dr_sennahati_s_sos_m_i_kom",
    "displayName": "Dr. Sennahati, S.Sos., M.I.Kom.",
    "studyProgram": "Desain Komunikasi Visual (S1)",
    "staffUnit": "Rektor",
    "nimNidn": "6334753654230093",
    "photoUrl": "https://i.ibb.co.com/XxNncNK3/SENNAHATI-4x6.png"
  },
  {
    "id": "pre_dosen_siti_hardiyanti_hz_s_st_m_kes",
    "displayName": "Siti Hardiyanti Hz, S.ST., M.Kes.",
    "studyProgram": "Kebidanan (DIII)",
    "staffUnit": "",
    "nimNidn": "8733770671230372",
    "photoUrl": "https://i.ibb.co.com/1YQxCJnH/SITI-HARDIANTI-HZ-4x6.png"
  },
  {
    "id": "pre_dosen_sitti_khadijah_nur_fajri_s_h_m_h",
    "displayName": "Sitti Khadijah Nur Fajri, S.H., M.H.",
    "studyProgram": "Hukum (S1)",
    "staffUnit": "",
    "nimNidn": "8951772673230232",
    "photoUrl": "https://i.ibb.co.com/ycCW2Xf3/SITTI-KHADIJAH-NUR-FAJRI-4x6.png"
  },
  {
    "id": "pre_dosen_st_zakiyah_s_h_i_m_pd_i",
    "displayName": "St. Zakiyah, S.H.I., M.Pd.I.",
    "studyProgram": "Kebidanan (DIII)",
    "staffUnit": "",
    "nimNidn": "9050764665237103",
    "photoUrl": "https://i.ibb.co.com/q3QLvTPW/ST-ZAKIYAH-4x6.png"
  },
  {
    "id": "pre_dosen_sumaifa_s_st_m_kes",
    "displayName": "Sumaifa, S.ST., M.Kes.",
    "studyProgram": "Kebidanan (DIII)",
    "staffUnit": "",
    "nimNidn": "2759769670230322",
    "photoUrl": "https://i.ibb.co.com/zhRxgW6P/SUMAIFA-4x6.png"
  },
  {
    "id": "pre_dosen_surya_dharma_s_pd_m_pd",
    "displayName": "Surya Dharma, S.Pd., M.Pd.",
    "studyProgram": "Teknik Lingkungan (S1)",
    "staffUnit": "",
    "nimNidn": "7054772673130243",
    "photoUrl": "https://i.ibb.co.com/JW4Kdqxd/SURYA-DHARMA-4x6.png"
  },
  {
    "id": "pre_dosen_syamsul_ishak_s_k_m_m_kes",
    "displayName": "Syamsul Ishak, S.K.M., M.Kes.",
    "studyProgram": "Administrasi Kesehatan (S1)",
    "staffUnit": "",
    "nimNidn": "3438770671130382",
    "photoUrl": "https://i.ibb.co.com/xqp7TGmx/SYAMSUL-ISHAK-4x6.png"
  },
  {
    "id": "pre_dosen_wardiman_dg_sipato_s_si_m_ling",
    "displayName": "Wardiman Dg Sipato, S.Si., M.Ling.",
    "studyProgram": "Teknik Lingkungan (S1)",
    "staffUnit": "",
    "nimNidn": "9961771672130242",
    "photoUrl": ""
  },
  {
    "id": "pre_dosen_widhy_andrian_pratama_s_h_m_h",
    "displayName": "Widhy Andrian Pratama, S.H., M.H.",
    "studyProgram": "Hukum (S1)",
    "staffUnit": "",
    "nimNidn": "2444773674130252",
    "photoUrl": "https://i.ibb.co.com/3yv9G4p1/WIDHY-ANDRIAN-PRATAMA-4x6.png"
  },
  {
    "id": "pre_dosen_zul_janwar_s_si_m_ling",
    "displayName": "Zul Janwar, S.Si., M.Ling.",
    "studyProgram": "Teknik Lingkungan (S1)",
    "staffUnit": "",
    "nimNidn": "8448771672130312",
    "photoUrl": "https://i.ibb.co.com/99GnRHnb/ZUL-JANWAR-4x6.png"
  }
];
