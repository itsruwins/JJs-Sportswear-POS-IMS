import type { Metadata } from "next";
import { ShopView } from "@/features/customer/shop/components/shop-view";
import { readQuery } from "@/features/customer/shop/model";
import { fetchShop } from "@/features/customer/shop/data";
import { getViewer } from "@/features/customer/shell/session";
import { createPublicClient } from "@/lib/supabase/public";
import { SHOP } from "@/lib/shop";

export const metadata: Metadata = {
  title: "Shop",
  description: `Made-to-order jersey designs and ready-made sportswear from ${SHOP.name} in ${SHOP.city}, with prices and sizes.`,
  robots: { index: true, follow: true },
};

export default async function ShopPage({ searchParams }: PageProps<"/shop">) {
  const { supabase, profile } = await getViewer();
  const query = readQuery(await searchParams);
  const { products, error } = await fetchShop(profile ? supabase : createPublicClient());
  return <ShopView products={products} error={Boolean(error)} query={query} live={Boolean(profile)} />;
}
