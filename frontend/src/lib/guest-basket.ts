import {createSafeStorage} from './browser-storage';
import type {Product} from './types';

const storage=createSafeStorage(()=>localStorage);
export const read=(key:string,fallback:string)=>storage.read(key,fallback);
function write(key:string,value:string){storage.write(key,value);window.dispatchEvent(new Event('chips-store'));}
export function subscribe(listener:()=>void) {
  function external(event:StorageEvent){storage.invalidate(event.key);listener();}
  window.addEventListener('storage',external);
  window.addEventListener('chips-store',listener);
  return ()=>{window.removeEventListener('storage',external);window.removeEventListener('chips-store',listener);};
}
export function stringList(raw:string):string[]{
  try {const value:unknown=JSON.parse(raw);return Array.isArray(value)?[...new Set(value.filter((v):v is string=>typeof v==='string'))]:[];}
  catch{return [];}
}
export function toggleFavorite(id:string){
  const ids=stringList(read('chips:favorites','[]'));
  write('chips:favorites',JSON.stringify(ids.includes(id)?ids.filter(v=>v!==id):[...ids,id]));
}
const key='chips:guest-basket:v1';
export const guestSnapshot=()=>read(key,'');
export type GuestItem={id:string;slug?:string;priceRevision?:string;name:string;game?:Product['game'];marketHashName?:string};
function item(product:Product):GuestItem{
  return {id:product.id,slug:product.slug,priceRevision:product.priceRevision,name:product.name,game:product.game,marketHashName:product.marketHashName??product.name};
}
export function guestItems(catalog:Product[]):GuestItem[]{
  const raw=guestSnapshot();
  if(raw){try{const values:unknown=JSON.parse(raw);return Array.isArray(values)?values.filter(row=>row&&typeof row.id==='string'&&typeof row.name==='string'):[];}catch{return [];}}
  const ids=stringList(read('chips:cart','[]'));
  let cached:Product[]=[];try{const rows=JSON.parse(read('chips:cart-products','[]'));if(Array.isArray(rows))cached=rows;}catch{}
  return ids.map(id=>{const p=[...catalog,...cached].find(p=>p?.id===id);return p?{...item(p),priceRevision:undefined}:{id,name:id};});
}
export async function editGuest(catalog:Product[],incoming:Product[],remove:string[]=[]){
  const update=()=>{
    const rows=guestItems(catalog).filter(p=>!remove.includes(p.id)&&!remove.includes(p.slug??p.id));
    const unique=new Map(rows.map(p=>[p.slug??p.id,p]));
    for(const p of incoming)unique.set(p.slug??p.id,item(p));
    if(unique.size>50)throw new Error('Cart limit');
    write(key,JSON.stringify([...unique.values()]));
  };
  if(navigator.locks)await navigator.locks.request('chips-guest-cart',update);else update();
}
