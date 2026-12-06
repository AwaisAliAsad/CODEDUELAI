import LegalPage from "@/components/ui/LegalPage";

export const metadata = { title: "Terms · CodeDuel AI" };

export default function Terms() {
  return (
    <LegalPage title="Terms of use">
      <p>CodeDuel AI is provided for interview practice and learning. Scores are automated estimates based on a published rubric and are not a hiring decision.</p>
      <p>Do not share your account or attempt to misuse the service. The project team may change or pause the service at any time.</p>
    </LegalPage>
  );
}
