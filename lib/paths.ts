/** Where customers land after logging in. */
export const CUSTOMER_HOME = "/shop";

/** Every customer route. Kept free of UI imports, since proxy.ts reads it on every request. */
export const CUSTOMER_PATHS = ["/shop", "/cart", "/checkout", "/orders", "/design", "/chat", "/account"] as const;

/** The customer routes anyone can open. Logging in only comes up at checkout. */
export const OPEN_PATHS = ["/shop", "/cart"] as const;

const under = (paths: readonly string[], path: string) => {
  const pathname = path.split(/[?#]/)[0];
  return paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));
};

/** Takes a path with or without its query ("/orders/new?product=…"). */
export const isCustomerPath = (path: string) => under(CUSTOMER_PATHS, path);

export const isOpenPath = (path: string) => under(OPEN_PATHS, path);
