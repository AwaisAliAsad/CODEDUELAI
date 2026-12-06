import LegalPage from "@/components/ui/LegalPage";

export const metadata = { title: "Privacy · CodeDuel AI" };

export default function Privacy() {
  return (
    <LegalPage title="Privacy">
      <p>CodeDuel AI is a university final year project. We store your name, email, a hashed password, your interview answers and your scores so you can see your reports.</p>
      <p>Your camera video is analysed inside your browser with Face-API.js. It is never recorded or uploaded. Only three percentages (face presence, eye contact and composure) are sent to our server.</p>
      <p>Voice input uses your browser&apos;s speech recognition. The text of your answers is stored with your interview so it can be scored.</p>
      <p>We do not sell or share your data. To delete your account and data, contact the project team.</p>
    </LegalPage>
  );
}
