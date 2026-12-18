import type { Metadata } from "next";
import { AboutPageContent } from "@/components/about-page-content";
import { SiteFrame } from "@/components/site-frame";

const ABOUT_ZAS_URL = "https://zamzameena.com/about-zas";
const ABOUT_ZAS_DESCRIPTION =
  "About ZAS, an integrated business ecosystem connecting products, businesses, markets, partners, and technology through intelligence-led operations.";

export const metadata: Metadata = {
  title: { absolute: "About ZAS | ZAMZAMEENA AINSA SYNERGY" },
  description: ABOUT_ZAS_DESCRIPTION,
  alternates: { canonical: ABOUT_ZAS_URL },
  openGraph: {
    type: "website",
    url: ABOUT_ZAS_URL,
    siteName: "ZAMZAMEENA AINSA SYNERGY",
    title: "About ZAS | ZAMZAMEENA AINSA SYNERGY",
    description: ABOUT_ZAS_DESCRIPTION,
  },
};

export default function AboutZasPage() {
  return (
    <SiteFrame variant="about-design">
      <AboutPageContent />
    </SiteFrame>
  );
}
