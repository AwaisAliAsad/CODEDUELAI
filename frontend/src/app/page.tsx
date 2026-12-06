import Navbar from "@/components/landing/Navbar";
import Hero from "@/components/landing/Hero";
import Benefits from "@/components/landing/Benefits";
import TaglineReveal from "@/components/landing/TaglineReveal";
import HowItWorks from "@/components/landing/HowItWorks";
import RubricSection from "@/components/landing/RubricSection";
import Faq, { FAQS } from "@/components/landing/Faq";
import Footer, { FinalCta } from "@/components/landing/Footer";

const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQS.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
};

export default function LandingPage() {
  return (
    <>
      <Navbar />
      <main id="main">
        <Hero />
        <Benefits />
        <TaglineReveal />
        <HowItWorks />
        <RubricSection />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }} />
    </>
  );
}
