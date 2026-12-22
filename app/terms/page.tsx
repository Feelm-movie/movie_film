import LegalDocument, { legalMetadata } from "../_legal/LegalDocument";
import { terms } from "@/content/legal";

// 이용약관(/terms). 문구는 content/legal.ts, 화면 틀은 app/_legal/LegalDocument.tsx
export const metadata = legalMetadata(terms);

export default function TermsPage() {
  return <LegalDocument doc={terms} />;
}
