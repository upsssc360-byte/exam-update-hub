export interface ExamPortal {
  readonly id: string;
  readonly org: string;
  readonly url: string;
  readonly tier: 1 | 2 | 3;
}

export const ALL_EXAM_PORTALS: readonly ExamPortal[] = [
  {
    "id": "upsc",
    "org": "UPSC",
    "url": "https://www.upsc.gov.in/whats-new",
    "tier": 1
  },
  {
    "id": "ssc",
    "org": "SSC",
    "url": "https://ssc.gov.in/home/notice-board",
    "tier": 1
  },
  {
    "id": "nta",
    "org": "NTA",
    "url": "https://nta.ac.in/NoticeBoardArchive",
    "tier": 1
  },
  {
    "id": "rrb",
    "org": "RRB",
    "url": "https://www.rrbcdg.gov.in/",
    "tier": 1
  },
  {
    "id": "ibps",
    "org": "IBPS",
    "url": "https://www.ibps.in/",
    "tier": 1
  },
  {
    "id": "sbi",
    "org": "SBI",
    "url": "https://sbi.co.in/web/careers/current-openings",
    "tier": 1
  },
  {
    "id": "rbi",
    "org": "RBI",
    "url": "https://opportunities.rbi.org.in/Scripts/Vacancies.aspx",
    "tier": 1
  },
  {
    "id": "nabard",
    "org": "NABARD",
    "url": "https://www.nabard.org/careers-notices1.aspx?cid=693&id=26",
    "tier": 1
  },
  {
    "id": "fci",
    "org": "FCI",
    "url": "https://fci.gov.in/",
    "tier": 1
  },
  {
    "id": "ctet",
    "org": "CTET",
    "url": "https://ctet.nic.in/",
    "tier": 1
  },
  {
    "id": "epfo",
    "org": "EPFO",
    "url": "https://www.epfindia.gov.in/site_en/Recruitments.php",
    "tier": 2
  },
  {
    "id": "icar",
    "org": "ICAR",
    "url": "https://icar.org.in/",
    "tier": 2
  },
  {
    "id": "asrb",
    "org": "ASRB",
    "url": "https://www.asrb.org.in/",
    "tier": 2
  },
  {
    "id": "india_post",
    "org": "India Post",
    "url": "https://www.indiapost.gov.in/",
    "tier": 2
  },
  {
    "id": "ap_psc",
    "org": "APPSC",
    "url": "https://psc.ap.gov.in/",
    "tier": 3
  },
  {
    "id": "ar_psc",
    "org": "APPSC",
    "url": "https://appsc.gov.in/",
    "tier": 3
  },
  {
    "id": "as_psc",
    "org": "APSC",
    "url": "https://apsc.nic.in/",
    "tier": 3
  },
  {
    "id": "br_bpsc",
    "org": "BPSC",
    "url": "https://www.bpsc.bih.nic.in/",
    "tier": 2
  },
  {
    "id": "cg_psc",
    "org": "CGPSC",
    "url": "https://psc.cg.gov.in/",
    "tier": 2
  },
  {
    "id": "ga_psc",
    "org": "GPSC",
    "url": "https://gpsc.goa.gov.in/",
    "tier": 3
  },
  {
    "id": "gj_psc",
    "org": "GPSC",
    "url": "https://gpsc.gujarat.gov.in/",
    "tier": 2
  },
  {
    "id": "hr_psc",
    "org": "HPSC",
    "url": "https://hpsc.gov.in/",
    "tier": 2
  },
  {
    "id": "hp_psc",
    "org": "HPPSC",
    "url": "https://hppsc.hp.gov.in/",
    "tier": 3
  },
  {
    "id": "jh_psc",
    "org": "JPSC",
    "url": "https://www.jpsc.gov.in/",
    "tier": 2
  },
  {
    "id": "ka_psc",
    "org": "KPSC",
    "url": "https://kpsc.kar.nic.in/",
    "tier": 2
  },
  {
    "id": "kl_psc",
    "org": "Kerala PSC",
    "url": "https://www.keralapsc.gov.in/",
    "tier": 2
  },
  {
    "id": "mp_psc",
    "org": "MPPSC",
    "url": "https://mppsc.mp.gov.in/",
    "tier": 2
  },
  {
    "id": "mh_psc",
    "org": "MPSC",
    "url": "https://mpsc.gov.in/home",
    "tier": 2
  },
  {
    "id": "mn_psc",
    "org": "MPSC",
    "url": "https://mpscmanipur.gov.in/",
    "tier": 3
  },
  {
    "id": "ml_psc",
    "org": "MPSC",
    "url": "https://mpsc.meghalaya.gov.in/",
    "tier": 3
  },
  {
    "id": "mz_psc",
    "org": "MPSC",
    "url": "https://mpsc.mizoram.gov.in/",
    "tier": 3
  },
  {
    "id": "nl_psc",
    "org": "NPSC",
    "url": "https://npsc.nagaland.gov.in/",
    "tier": 3
  },
  {
    "id": "od_psc",
    "org": "OPSC",
    "url": "https://www.opsc.gov.in/",
    "tier": 3
  },
  {
    "id": "pb_psc",
    "org": "PPSC",
    "url": "https://www.ppsc.gov.in/",
    "tier": 3
  },
  {
    "id": "rj_psc",
    "org": "RPSC",
    "url": "https://rpsc.rajasthan.gov.in/",
    "tier": 2
  },
  {
    "id": "sk_psc",
    "org": "SPSC",
    "url": "https://spsc.sikkim.gov.in/",
    "tier": 3
  },
  {
    "id": "tn_psc",
    "org": "TNPSC",
    "url": "https://www.tnpsc.gov.in/",
    "tier": 2
  },
  {
    "id": "ts_psc",
    "org": "TGPSC",
    "url": "https://www.tgpsc.gov.in/",
    "tier": 3
  },
  {
    "id": "tr_psc",
    "org": "TPSC",
    "url": "https://tpsc.tripura.gov.in/",
    "tier": 3
  },
  {
    "id": "up_psc",
    "org": "UPPSC",
    "url": "https://uppsc.up.nic.in/",
    "tier": 1
  },
  {
    "id": "up_sssc",
    "org": "UPSSSC",
    "url": "https://upsssc.gov.in/AllNotifications.aspx",
    "tier": 1
  },
  {
    "id": "up_prpb",
    "org": "UPPRPB",
    "url": "https://uppbpb.gov.in/Home/Notice",
    "tier": 1
  },
  {
    "id": "up_deled",
    "org": "UP_DELED",
    "url": "https://updeled.gov.in/",
    "tier": 1
  },
  {
    "id": "uk_psc",
    "org": "UKPSC",
    "url": "https://psc.uk.gov.in/",
    "tier": 2
  },
  {
    "id": "wb_psc",
    "org": "WBPSC",
    "url": "https://pscwbapplication.in/",
    "tier": 2
  },
  {
    "id": "an_erecruitment",
    "org": "AN_ERECRUITMENT",
    "url": "https://erecruitment.andamannicobar.gov.in/",
    "tier": 3
  },
  {
    "id": "ch_education_recruitment",
    "org": "CH_EDUCATION_RECRUITMENT",
    "url": "https://chdeducation.gov.in/page/viewpage/43",
    "tier": 3
  },
  {
    "id": "ddd_recruitment",
    "org": "DDD_RECRUITMENT",
    "url": "https://ddd.gov.in/notice-category/recruitments/",
    "tier": 3
  },
  {
    "id": "dl_dsssb",
    "org": "DSSSB",
    "url": "https://dsssb.delhi.gov.in/recruitment",
    "tier": 2
  },
  {
    "id": "jk_psc",
    "org": "JKPSC",
    "url": "https://jkpsc.nic.in/",
    "tier": 3
  },
  {
    "id": "la_recruitment",
    "org": "LA_RECRUITMENT",
    "url": "https://ladakh.gov.in/recruitment-corner/",
    "tier": 3
  },
  {
    "id": "ld_recruitment",
    "org": "LD_RECRUITMENT",
    "url": "https://lakshadweep.gov.in/notice_category/recruitment/",
    "tier": 3
  },
  {
    "id": "py_recruitment",
    "org": "PY_RECRUITMENT",
    "url": "https://py.gov.in/recruitment",
    "tier": 3
  },
  {
    "id": "supreme_court_india",
    "org": "Supreme Court of India",
    "url": "https://www.sci.gov.in/daily-order-rop/",
    "tier": 2
  },
  {
    "id": "ecourts_high_courts",
    "org": "ECOURTS_HIGH_COURTS",
    "url": "https://services.ecourts.gov.in/ecourtindia_v6/?p=high_court/index",
    "tier": 3
  },
  {
    "id": "allahabad_high_court",
    "org": "and Lucknow Bench",
    "url": "https://allahabadhighcourt.in/",
    "tier": 2
  },
  {
    "id": "patna_high_court",
    "org": "PATNA_HIGH_COURT",
    "url": "https://patnahighcourt.gov.in/esewa",
    "tier": 2
  },
  {
    "id": "delhi_high_court",
    "org": "High Court of Delhi",
    "url": "https://delhihighcourt.nic.in/web/",
    "tier": 2
  },
  {
    "id": "central_administrative_tribunal",
    "org": "CAT",
    "url": "https://cis.cgat.gov.in/catlive/introduction.php",
    "tier": 2
  }
] as const;
