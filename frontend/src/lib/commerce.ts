import type {CatalogApiProduct} from './catalog-adapter';

export type Customer = {id: string; steam: {connected: boolean; steamId64?: string}; email?: {address: string; verified: boolean}};
export type Wallet = {availableCoinMinor: number; heldCoinMinor: number};
export type StoreConfig = {
  paymentMethods: ('card'|'sbp')[];
  walletTopUp: {minimumCoinMinor: number; maximumCoinMinor: number; stepCoinMinor: number};
  capabilities: {guestSteamRefillEnabled: boolean; steamRefillEnabled: boolean; walletTopUpEnabled: boolean; checkoutEnabled: boolean};
};
export type CartResult = {
  version: number; canCheckout: boolean; totalCoinMinor: number;
  items: {product: CatalogApiProduct; availability: string; unitPriceCoinMinor: number}[];
};
export type CheckoutQuote = {id: string; expiresAt: string; cartVersion: number; totalCoinMinor: number; totalRubMinor: number; items: CatalogApiProduct[]};
export type PaymentQuote = {quoteId: string; expiresAt: string; fiatAmountMinor: number; feeRubMinor?: number; steamLogin?: string};
export type Payment = {
  id: string; purpose: 'wallet_topup' | 'steam_refill'; paymentStatus: string; fulfillmentStatus: string;
  fiatAmountMinor: number; checkoutUrl: string | null; canPay: boolean; failureReason: string | null; steamLogin: string | null;
};

export class CommerceError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly updatedQuote?: CheckoutQuote,
    readonly productTitle?: string,
  ) { super(code); }
}

type Options = {method?: 'GET'|'POST'|'PUT'|'DELETE'; csrf?: string; key?: string; signal?: AbortSignal};
export async function request<T>(path: string, body?: unknown, options: Options = {}): Promise<T> {
  const headers = new Headers({Accept:'application/json'});
  if (body !== undefined) headers.set('Content-Type','application/json');
  if (options.csrf) headers.set('X-CSRF-Token',options.csrf);
  if (options.key) headers.set('Idempotency-Key',options.key);
  const response = await fetch('/api' + path, {
    credentials:'same-origin', cache:'no-store', method:options.method ?? (body === undefined ? 'GET' : 'POST'),
    headers, signal:options.signal, body:body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const problem = await response.json().catch(()=>null);
    throw new CommerceError(response.status, problem?.code ?? problem?.message ?? 'REQUEST_FAILED', problem?.quote, problem?.productTitle);
  }
  return response.status === 204 ? undefined as T : await response.json() as T;
}

// Retry the exact financial instruction after a lost response, including after a reload.
type Instruction = {path: string; body: unknown; key: string};
function intentKey(owner:string, purpose:string) {return 'chips:operation:' + JSON.stringify([owner, purpose]);}
export function pendingInstruction(owner:string | undefined, purpose:string): Instruction | null {
  if (!owner || typeof window === 'undefined') return null;
  try {
    const stored=JSON.parse(sessionStorage.getItem(intentKey(owner,purpose)) ?? 'null');
    return stored && typeof stored.key === 'string' && typeof stored.path === 'string' ? stored : null;
  } catch {return null;}
}
export async function commitInstruction<T extends {id:string}>(owner:string,purpose:string,path:string,body:unknown,csrf:string) {
  const name=intentKey(owner,purpose);
  const instruction=pendingInstruction(owner,purpose) ?? {path,body,key:crypto.randomUUID()};
  if(instruction.path !== path) throw new Error('Invalid operation');
  sessionStorage.setItem(name,JSON.stringify(instruction));
  try {
    const result=await request<T>(path,instruction.body,{key:instruction.key,csrf});
    if(typeof result?.id !== 'string'||!result.id) throw new Error('Invalid receipt');
    sessionStorage.removeItem(name);
    return result;
  } catch(error) {
    if(error instanceof CommerceError && error.status>=400 && error.status<500 && ![401,403,408,429].includes(error.status))sessionStorage.removeItem(name);
    throw error;
  }
}
export function errorText(error: unknown, fallback: string) {
  if (error instanceof CommerceError) {
    if(error.status===429) return 'Слишком много запросов. Попробуйте чуть позже.';
    if(error.status===401) return 'Сессия завершилась. Войдите снова.';
    if(error.code==='PRODUCT_UNAVAILABLE') return error.productTitle
      ? `Предмет «${error.productTitle}» больше недоступен. Удалите его из корзины.`
      : 'Предмет больше недоступен. Проверьте корзину.';
    if(error.code==='CHECKOUT_REQUOTE_REQUIRED') return 'Цена в корзине изменилась. Проверьте новый итог перед покупкой.';
    if(error.code==='CART_UNAVAILABLE') return 'Проверьте корзину. Один из предметов больше недоступен.';
    if(error.status===409) return 'Условия изменились. Проверьте данные и повторите действие.';
  }
  return fallback;
}
