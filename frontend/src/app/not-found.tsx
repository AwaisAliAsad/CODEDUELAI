import { ButtonLink } from "@/components/ui/Button";
import NovaAvatar from "@/components/interview/NovaAvatar";

export default function NotFound() {
  return (
    <main id="main" className="flex min-h-screen flex-col items-center justify-center gap-6 px-4 text-center">
      <NovaAvatar mood="thinking" size={140} />
      <p className="caption-4 text-accent">404</p>
      <h1 className="heading-4">Nova could not find that page</h1>
      <p className="max-w-sm body-6 text-muted">The link may be broken or the page was moved.</p>
      <ButtonLink href="/">Back to home</ButtonLink>
    </main>
  );
}
