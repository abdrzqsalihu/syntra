import Cursor, { TapMarks } from "@/components/marketing/Cursor";
import SiteFooter from "@/components/marketing/SiteFooter";
import SiteHeader from "@/components/marketing/SiteHeader";

// Native scrolling throughout: the lifecycle stage is driven by real scroll
// position, and section jumps account for the floating navigation.
export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mk mk-grain min-h-dvh text-content">
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter />
      <Cursor />
      <TapMarks />
    </div>
  );
}
