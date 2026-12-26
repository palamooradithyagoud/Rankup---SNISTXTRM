import type { ExamLogoItem } from "@/types/landing";

/**
 * Competitive entrance exam catalog showcased in the scroll-driven dark band.
 * Official logos live in `public/logos/` and render on light cards for contrast.
 */
export const EXAM_LOGOS: ExamLogoItem[] = [
  {
    id: "jee-main",
    name: "JEE Main",
    subtitle: "National Testing Agency · Paper 1 & 2",
    badges: ["NATIONAL", "NTA"],
    logoSrc: "/logos/svgs/exam-logos/jee-main.svg",
    logoAlt: "National Testing Agency logo for JEE Main",
  },
  {
    id: "jee-adv",
    name: "JEE Advanced",
    subtitle: "IIT Joint Entrance Examination",
    badges: ["IIT JOINT", "NATIONAL"],
    logoSrc: "/logos/svgs/exam-logos/jee-advanced.svg",
    logoAlt: "JEE Advanced official logo",
  },
  {
    id: "neet",
    name: "NEET UG",
    subtitle: "National Medical Commission · Pre-Medical",
    badges: ["MEDICAL", "NMC"],
    logoSrc: "/logos/neet.jpg",
    logoAlt: "National Medical Commission logo for NEET UG",
  },
  {
    id: "tseamcet",
    name: "TS EAMCET",
    subtitle: "JNTUH · Telangana State EAPCET",
    badges: ["TELANGANA", "JNTUH"],
    logoSrc: "/logos/svgs/exam-logos/ts-eamcet.svg",
    logoAlt: "JNTU Hyderabad official logo for TS EAMCET",
  },
  {
    id: "apemcet",
    name: "AP EAMCET",
    subtitle: "APSCHE · Andhra Pradesh EAPCET",
    badges: ["ANDHRA PRADESH", "APSCHE"],
    logoSrc: "/logos/svgs/exam-logos/ap-eamcet.svg",
    logoAlt: "APSCHE official logo for AP EAMCET",
  },
  {
    id: "bits",
    name: "BITSAT",
    subtitle: "Birla Institute of Technology & Science",
    badges: ["BITS PILANI", "ENGINEERING"],
    logoSrc: "/logos/svgs/exam-logos/bitsat.svg",
    logoAlt: "BITS Pilani official crest logo",
  },
  {
    id: "vit",
    name: "VITEEE",
    subtitle: "Vellore Institute of Technology",
    badges: ["VELLORE", "VIT"],
    logoSrc: "/logos/svgs/exam-logos/viteee.svg",
    logoAlt: "Vellore Institute of Technology official logo",
  },
];

export const PRACTICE_PROFILE_STORAGE_KEY = "practice_student_profile";

export interface ExamPickItem {
  id: string;
  label: string;
  meta: string;
  logoSrc: string;
}

export interface PracticeStudentProfile {
  name: string;
  stream: "engineering" | "medical";
  classLevel: string;
  examYear: string;
  exams: string[];
  examDates?: Record<string, string>;
}

export const ENGINEERING_EXAMS: ExamPickItem[] = [
  {
    id: "jee-main",
    label: "JEE Main",
    meta: "NTA · Paper 1",
    logoSrc: "/logos/svgs/exam-logos/jee-main.svg",
  },
  {
    id: "jee-adv",
    label: "JEE Advanced",
    meta: "IIT · Paper 1 & 2",
    logoSrc: "/logos/svgs/exam-logos/jee-advanced.svg",
  },
  {
    id: "bitsat",
    label: "BITSAT",
    meta: "BITS Pilani",
    logoSrc: "/logos/svgs/exam-logos/bitsat.svg",
  },
  {
    id: "mht-cet",
    label: "MHT CET",
    meta: "Maharashtra CET",
    logoSrc: "/logos/svgs/exam-logos/mht-cet.svg",
  },
  {
    id: "kcet",
    label: "KCET",
    meta: "Karnataka KEA",
    logoSrc: "/logos/svgs/exam-logos/kcet.svg",
  },
  {
    id: "nda",
    label: "NDA",
    meta: "UPSC Defence",
    logoSrc: "/logos/svgs/exam-logos/nda.svg",
  },
  {
    id: "iat",
    label: "IAT (IISER)",
    meta: "IISER Aptitude",
    logoSrc: "/logos/svgs/exam-logos/iat-iiser.svg",
  },
  {
    id: "ap-eamcet",
    label: "AP EAMCET",
    meta: "APSCHE",
    logoSrc: "/logos/svgs/exam-logos/ap-eamcet.svg",
  },
  {
    id: "ts-eamcet",
    label: "TS EAMCET",
    meta: "TGCHE",
    logoSrc: "/logos/svgs/exam-logos/ts-eamcet.svg",
  },
  {
    id: "viteee",
    label: "VITEEE",
    meta: "VIT Vellore",
    logoSrc: "/logos/svgs/exam-logos/viteee.svg",
  },
  {
    id: "comedk",
    label: "COMEDK",
    meta: "UGET Engineering",
    logoSrc: "/logos/svgs/exam-logos/comedk.svg",
  },
  {
    id: "wbjee",
    label: "WBJEE",
    meta: "West Bengal JEE",
    logoSrc: "/logos/svgs/exam-logos/wbjee.svg",
  },
  {
    id: "met",
    label: "Manipal (MET)",
    meta: "MAHE Entrance",
    logoSrc: "/logos/svgs/exam-logos/manipal-met.svg",
  },
  {
    id: "nest",
    label: "NEST (NISER)",
    meta: "NISER & UM-DAE",
    logoSrc: "/logos/svgs/exam-logos/nest-niser.svg",
  },
];

export const MEDICAL_EXAMS: ExamPickItem[] = [
  { id: "neet-ug", label: "NEET UG", meta: "NTA · Medical", logoSrc: "/logos/neet.jpg" },
];

export const ALL_PRACTICE_EXAMS: ExamPickItem[] = [...ENGINEERING_EXAMS, ...MEDICAL_EXAMS];
