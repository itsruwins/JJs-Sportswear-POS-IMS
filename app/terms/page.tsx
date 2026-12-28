import type { Metadata } from "next";
import { TermsView } from "@/features/shared/terms/components/terms-view";
import { SHOP } from "@/lib/shop";

export const metadata: Metadata = {
  title: "Terms and Conditions",
  description: `How ordering, down payments, refunds, and pickup work at ${SHOP.name}.`,
};

export default function TermsPage() {
  return <TermsView />;
}
