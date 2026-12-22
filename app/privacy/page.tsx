import LegalDocument, { legalMetadata } from "../_legal/LegalDocument";
import { privacyPolicy } from "@/content/legal";

// 개인정보 처리방침(/privacy). 문구는 content/legal.ts, 화면 틀은 app/_legal/LegalDocument.tsx
export const metadata = legalMetadata(privacyPolicy);

export default function PrivacyPage() {
  return <LegalDocument doc={privacyPolicy} />;
}
