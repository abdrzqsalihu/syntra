import SiteFooter from "@/components/marketing/SiteFooter";
import SiteHeader from "@/components/marketing/SiteHeader";
import SmoothScroll from "@/components/SmoothScroll";

/**
 * The marketing site now runs on the product's own type (Manrope) and
 * colour tokens (--sy-*), not the old editorial Fraunces/Instrument Serif
 * voice on a fixed plum-950 floor. It reads as the front door of the real
 * product rather than a separate brand exercise.
 */
export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative bg-canvas text-content">
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter />
      {/* Smooth scrolling is a marketing-site device; product screens keep native scrolling. */}
      <SmoothScroll />
    </div>
  );
}
