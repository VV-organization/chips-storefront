'use client';
import {useCallback,useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {mapProduct,type CatalogApiProduct} from './catalog-adapter';
import {CommerceError,request,type CartResult,type Customer} from './commerce';
import {editGuest,guestItems,guestSnapshot,subscribe,type GuestItem} from './guest-basket';
import type {Product} from './types';

type Identity={user:Customer;csrf:string};
type Resolved={saved:GuestItem;product?:Product;unavailable?:boolean};
type Basket={owner:string;result:CartResult};
type Notice={label:string;count:number};

async function resolveGuest(saved:GuestItem,catalog:Product[],signal:AbortSignal):Promise<Resolved>{
  try{
    const known=catalog.find(product=>product.id===saved.id);
    const slug=saved.slug??known?.slug;
    if(slug){
      const dto=await request<CatalogApiProduct>('/catalog/'+encodeURIComponent(slug),undefined,{signal});
      return {saved,product:mapProduct(dto)};
    }
    if(saved.marketHashName){
      const result=await request<{items:CatalogApiProduct[]}>('/catalog/by-hash',{game:saved.game??'cs2',marketHashNames:[saved.marketHashName]},{signal});
      if(result.items[0])return {saved,product:mapProduct(result.items[0])};
    }
    return {saved,unavailable:true};
  }catch(error){
    if(error instanceof CommerceError&&error.status===404)return {saved,unavailable:true};
    throw error;
  }
}
function buyable(product:Product):product is Product & {slug:string;priceRevision:string}{
  return product.availability==='available' && !!product.slug && !!product.priceRevision;
}

export function useShopCart(catalog:Product[],identity:Identity|null,sessionReady:boolean,onNotice:(notice:Notice)=>void){
  const [basket,setBasket]=useState<Basket|null>(null);
  const [cartError,setCartError]=useState('');
  const [pending,setPending]=useState(0);
  const [revision,setRevision]=useState(0);
  const [guestResult,setGuestResult]=useState<{key:string;rows:Resolved[];failed?:boolean}|null>(null);
  const customer=identity?.user.steam.connected?identity:null;
  const owner=customer?.user.id;
  const snapshot=useSyncExternalStore(subscribe,guestSnapshot,()=>'');
  const saved=useMemo(()=>guestItems(catalog),[catalog,snapshot]); // eslint-disable-line react-hooks/exhaustive-deps
  const guestKey=JSON.stringify([saved,revision]);
  useEffect(()=>{
    if(!saved.length)return;
    const controller=new AbortController();
    Promise.all(saved.map(row=>resolveGuest(row,catalog,controller.signal))).then(rows=>{
      if(!controller.signal.aborted)setGuestResult({key:guestKey,rows});
    }).catch(()=>{if(!controller.signal.aborted)setGuestResult({key:guestKey,rows:[],failed:true});});
    return ()=>controller.abort();
  },[catalog,guestKey,saved]);
  const resolved=guestResult?.key===guestKey?guestResult:null;
  const refreshCart=useCallback(()=>setRevision(n=>n+1),[]);
  const current=basket?.owner===owner?basket?.result:null;
  const queue=useRef<Promise<void>>(Promise.resolve());
  const accept=useCallback((owner:string,result:CartResult)=>{
    setBasket(previous=>previous?.owner===owner&&previous.result.version>result.version?previous:{owner,result});
  },[]);
  const [loaded,setLoaded]=useState('');
  const loadKey=JSON.stringify([owner,revision]);
  useEffect(()=>{
    if(!owner)return;
    const controller=new AbortController();
    request<CartResult>('/cart',undefined,{signal:controller.signal}).then(result=>{
      if(!controller.signal.aborted){accept(owner,result);setLoaded(loadKey);}
    }).catch(()=>{if(!controller.signal.aborted){setLoaded(loadKey);setCartError('Не удалось загрузить корзину. Повторите запрос.');}});
    return ()=>controller.abort();
  },[owner,loadKey,accept]);
  const mutate=useCallback((work:(version:number,csrf:string)=>Promise<CartResult>,success?:()=>Promise<void>|void)=>{
    if(!customer)return;
    setPending(n=>n+1);
    queue.current=queue.current.then(async()=>{
      // Read inside the queue so concurrent tabs and consecutive clicks use a current version.
      const latest=await request<CartResult>('/cart');
      const result=await work(latest.version,customer.csrf);
      accept(customer.user.id,result);
      await success?.();
    }).catch(error=>{
      setCartError(error instanceof CommerceError && error.status===409?'Цена, наличие или состав корзины изменились. Проверьте выбор ещё раз.':'Не удалось обновить корзину. Повторите действие.');
      refreshCart();
    }).finally(()=>setPending(n=>n-1));
  },[customer,accept,refreshCart]);
  const merge=useCallback((products:Product[],success?:()=>Promise<void>|void)=>{
    if(products.length===0 || !products.every(buyable)){setCartError('Один из предметов недоступен. Проверьте выбор.');return;}
    const items=[...new Map(products.map(p=>[p.slug,{productSlug:p.slug,priceRevision:p.priceRevision}])).values()];
    const key=crypto.randomUUID();
    mutate((expectedCartVersion,csrf)=>request<CartResult>('/cart/items/merge',{expectedCartVersion,items},{key,csrf}),success);
  },[mutate]);
  const migrationToken=useRef('');
  const [skipped,setSkipped]=useState('');
  const migrationId=JSON.stringify([owner,saved]);
  const changes=resolved?.rows.some(({saved,product})=>!product||!buyable(product)||product.priceRevision!==saved.priceRevision);
  const migrate=useCallback((rows:Resolved[])=>{
    const products=rows.flatMap(row=>row.product&&buyable(row.product)?[row.product]:[]);
    const ids=rows.filter(row=>row.product&&buyable(row.product)).map(row=>row.saved.id);
    merge(products,()=>editGuest(catalog,[],ids));
  },[merge,catalog]);
  useEffect(()=>{
    if(!owner||!current||!resolved?.rows.length||changes||migrationToken.current===migrationId)return;
    migrationToken.current=migrationId;
    migrate(resolved.rows);
  },[owner,current,resolved,changes,migrationId,migrate]);
  const review=owner&&resolved?.rows.length&&(changes||cartError)&&skipped!==migrationId?resolved.rows:null;
  function addMany(products:Product[]){
    if(!sessionReady){setCartError('Не удалось проверить сессию. Обновите страницу и повторите действие.');return;}
    if(!products.length||!products.every(buyable)){setCartError('Один из предметов недоступен. Проверьте выбор.');return;}
    const unique=[...new Map(products.map(p=>[p.slug,p])).values()];
    const notice=()=>onNotice({count:unique.length,label:unique.length===1?unique[0].name:unique.map(p=>p.weapon).join(' + ')});
    if(customer){merge(unique,notice);return;}
    void editGuest(catalog,unique).then(notice).catch(()=>setCartError('Не удалось сохранить предметы. В корзине может быть до 50 предметов.'));
  }
  function remove(id:string){
    if(!customer){void editGuest(catalog,[],[id]);return;}
    mutate((expectedCartVersion,csrf)=>request<CartResult>('/cart/items/'+encodeURIComponent(id),{expectedCartVersion},{method:'DELETE',csrf,key:crypto.randomUUID()}));
  }
  const guestCart=saved.flatMap(row=>{
    const record=resolved?.rows.find(r=>r.saved.id===row.id);
    const p=record?.product??catalog.find(p=>p.id===row.id||!!row.slug&&p.slug===row.slug);
    return p?[p]:[];
  });
  const cart=current&&owner?current.items.map(line=>({...mapProduct(line.product),priceMinor:line.unitPriceCoinMinor})):owner?[]:guestCart;
  const guestMissing=!owner&&resolved?resolved.rows.filter(r=>!r.product):[];
  return {cart,guestMissing,cartVersion:current?.version??0,canCheckout:!!current?.canCheckout,
    cartLoading:pending>0||(owner?loaded!==loadKey:!!saved.length&&!resolved),
    cartError:cartError || (resolved?.failed?'Не удалось загрузить сохранённые предметы.':''),
    dismissError:()=>{setCartError('');if(resolved?.failed)refreshCart();},refreshCart,
    review,skipReview:()=>setSkipped(migrationId),confirmReview:()=>{if(review)migrate(review);},
    discardReview:()=>editGuest(catalog,[],saved.map(row=>row.id)),
    add:(p:Product)=>addMany([p]),addMany,remove};
}
