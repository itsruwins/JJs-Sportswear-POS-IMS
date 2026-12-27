import type { SupabaseClient } from "@supabase/supabase-js";
import { frontPhoto } from "@/features/customer/shop/model";
import { guestPieces, readGuestCart, type GuestLine } from "./guest";
import type { CartLine } from "./model";

type CartRow = {
  variant_id: string;
  quantity: number;
  product_variants: {
    size: string | null;
    color: string | null;
    price: number | string;
    stock_quantity: number;
    low_stock_threshold: number;
    is_active: boolean;
    products: {
      id: string;
      name: string;
      is_active: boolean;
      made_to_order: boolean | null;
      product_images: { image_url: string; is_primary: boolean; created_at: string }[] | null;
    } | null;
  } | null;
};

const VARIANT_SELECT = `
  size, color, price, stock_quantity, low_stock_threshold, is_active,
  products ( id, name, is_active, made_to_order, product_images (image_url, is_primary, created_at) )
`;
const CART_SELECT = `variant_id, quantity, product_variants (${VARIANT_SELECT})`;

/** The table isn't there until the cart migration runs. */
export const cartMissing = (error: { code?: string } | null) => error?.code === "PGRST205" || error?.code === "42P01";

function toLine(r: CartRow): CartLine {
  const v = r.product_variants;
  const p = v?.products;
  const sellable = v && p && v.is_active && p.is_active;
  if (!sellable) return { variantId: r.variant_id, quantity: r.quantity, item: null };
  const photos = [...(p.product_images ?? [])]
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.created_at.localeCompare(b.created_at))
    .map((i) => i.image_url);
  const stock = Math.max(0, v.stock_quantity);
  return {
    variantId: r.variant_id,
    quantity: r.quantity,
    item: {
      productId: p.id,
      name: p.name,
      image: frontPhoto(photos),
      size: v.size ?? "One size",
      color: v.color ?? "One color",
      price: Number(v.price),
      stock,
      low: !p.made_to_order && stock > 0 && stock <= v.low_stock_threshold,
      madeToOrder: !!p.made_to_order,
    },
  };
}

/** The customer's cart, oldest line first, each joined to today's price and stock. */
export async function fetchCart(supabase: SupabaseClient, customerId: string) {
  const { data, error } = await supabase
    .from("cart_items")
    .select(CART_SELECT)
    .eq("customer_id", customerId)
    .order("created_at")
    .order("variant_id")
    .returns<CartRow[]>();
  return { lines: (data ?? []).map(toLine), error, missing: cartMissing(error) };
}

/** A visitor's cart, joined to today's price and stock the same way. */
export async function fetchGuestCart(supabase: SupabaseClient, guest: GuestLine[]) {
  if (guest.length === 0) return { lines: [] as CartLine[], error: null, missing: false };
  const { data, error } = await supabase
    .from("product_variants")
    .select(`id, ${VARIANT_SELECT}`)
    .in("id", guest.map((l) => l.variantId))
    .returns<({ id: string } & NonNullable<CartRow["product_variants"]>)[]>();
  const found = new Map((data ?? []).map((v) => [v.id, v]));
  const lines = guest.map((l) => toLine({ variant_id: l.variantId, quantity: l.quantity, product_variants: found.get(l.variantId) ?? null }));
  return { lines, error, missing: false };
}

/** Quantity in the cart per variant: the product page shows what's already in it. */
export async function fetchCartQuantities(supabase: SupabaseClient, customerId: string) {
  const { data } = await supabase
    .from("cart_items")
    .select("variant_id, quantity")
    .eq("customer_id", customerId)
    .returns<{ variant_id: string; quantity: number }[]>();
  return Object.fromEntries((data ?? []).map((r) => [r.variant_id, r.quantity])) as Record<string, number>;
}

/** Pieces in the cart, for the bag in the top bar. Zero before the migration runs. */
export async function fetchCartCount(supabase: SupabaseClient, customerId: string) {
  const { data } = await supabase.from("cart_items").select("quantity").eq("customer_id", customerId).returns<{ quantity: number }[]>();
  return (data ?? []).reduce((sum, r) => sum + r.quantity, 0);
}

/** The bag's count for whoever is looking: the account's cart, or the one on this device. */
export async function fetchViewerCartCount({ supabase, profile }: { supabase: SupabaseClient; profile: { id: string } | null }) {
  return profile ? fetchCartCount(supabase, profile.id) : guestPieces(await readGuestCart());
}
