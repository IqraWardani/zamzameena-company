import Image from "next/image";
import Link from "next/link";
import { Mail } from "lucide-react";
import { homePageContent } from "@/data/home-page";

function ConnectIcon({ label }: { label: string }) {
  switch (label) {
    case "Email":
      return <Mail size={18} strokeWidth={1.75} />;
    case "Instagram":
      return <Image src="/images/figma/instagram.svg" alt="" width={18} height={18} />;
    case "Whatsapp":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fillRule="evenodd"
            d="M20.52 3.48A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.89c0 2.096.548 4.143 1.588 5.946L0 24l6.335-1.661a11.87 11.87 0 0 0 5.68 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.82 11.82 0 0 0-3.48-8.406ZM12.04 21.785h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.002-5.45 4.437-9.884 9.893-9.884a9.83 9.83 0 0 1 6.99 2.897 9.82 9.82 0 0 1 2.893 6.994c-.003 5.45-4.437 9.885-9.892 9.885Zm5.421-7.403c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.198-.347.223-.644.075-.297-.149-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.372-.025-.521-.075-.149-.669-1.612-.916-2.208-.242-.579-.487-.5-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.262.489 1.694.626.712.227 1.36.195 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347Z"
          />
        </svg>
      );
    default:
      return null;
  }
}

export function SiteFooter() {
  const { footer } = homePageContent;

  return (
    <footer className="home-design-footer">
      <div className="home-design-footer-main">
        <div className="home-design-footer-brand">
          <Link href="/" aria-label="Zamzameena Ainsa Synergy home">
            <Image src="/images/figma/footer-logo.png" alt="Zamzameena Holding Division logo" width={100} height={67} />
          </Link>
          <p>{footer.description}</p>
          <a className="home-design-footer-email" href={`mailto:${footer.email}`}>
            {footer.email}
          </a>
          <div className="home-design-social-icons" aria-label="Social media">
            {footer.socialIcons.map((social) => (
              <Image key={social.name} src={social.src} alt={social.name} width={20} height={20} />
            ))}
          </div>
        </div>

        <nav className="home-design-footer-column" aria-label="Quick links">
          <h2>Quick Links</h2>
          <ul>
            {footer.quickLinks.map((link) => (
              <li key={link.label}>
                <Link href={link.href}>{link.label}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="home-design-footer-column">
          <h2>Connect</h2>
          <ul>
            {footer.connectLinks.map((link) => {
              const label = link.label === "Whatsapp" ? "WhatsApp" : link.label;

              return (
                <li key={link.label}>
                  <a
                    className="home-design-footer-connect-link"
                    href={link.href}
                    target={link.href.startsWith("http") ? "_blank" : undefined}
                    rel={link.href.startsWith("http") ? "noreferrer" : undefined}
                  >
                    <span className="home-design-footer-connect-icon" aria-hidden="true">
                      <ConnectIcon label={link.label} />
                    </span>
                    <span className="home-design-footer-connect-label">{label}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <p className="home-design-copyright">© {new Date().getFullYear()} Zamzameena Ainsa Synergy. All rights reserved.</p>
    </footer>
  );
}
