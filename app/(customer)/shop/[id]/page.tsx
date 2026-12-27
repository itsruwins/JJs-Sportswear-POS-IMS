import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { pageShell } from "@/features/customer/shell/components/page-parts";
import { ProductView } from "@/features/customer/shop/components/product-view";
import { fetchShop } from "@/features/customer/shop/data";
import { fetchCartQuantities } from "@/features/customer/cart/data";
import { readGuestCart } from "@/features/customer/cart/guest";
import { getViewer } from "@/features/customer/shell/session";
import { createPublicClient } from "@/lib/supabase/public";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: PageProps<"/shop/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!UUID.test(id)) return { title: "Shop" };
  const { data } = await createPublicClient().from("products").select("name").eq("id", id).maybeSingle<{ name: string }>();
  return { title: data?.name ?? "Shop", robots: { index: Boolean(data), follow: true } };
}

export default async function ProductPage({ params }: PageProps<"/shop/[id]">) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, profile } = await getViewer();

  // One catalog read serves the product and its "more like this" row.
  const [{ products, error }, inCart] = await Promise.all([
    fetchShop(profile ? supabase : createPublicClient()),
    profile
      ? fetchCartQuantities(supabase, profile.id)
      : readGuestCart().then((lines) => Object.fromEntries(lines.map((l) => [l.variantId, l.quantity])) as Record<string, number>),
  ]);
  if (error) {
    return (
      <div className={pageShell}>
        <p role="alert" className="auth-alert rounded-2xl px-5 py-4 text-[0.9375rem]">
          We couldn’t load this product just now. Check your connection, then refresh the page.
        </p>
      </div>
    );
  }
  const product = products.find((p) => p.id === id);
  if (!product) notFound();

  return <ProductView product={product} products={products} inCart={inCart} live={Boolean(profile)} />;
}
