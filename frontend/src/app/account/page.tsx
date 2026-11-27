import {AccountView} from '@/components/account-view';
export const metadata={title:'Личный кабинет'};
export default async function Page({searchParams}:{searchParams:Promise<{tab?:string;amount?:string;returnTo?:string}>}){
  const {tab,amount,returnTo}=await searchParams;
  return <AccountView initialTab={tab} amount={amount} returnToCart={returnTo==='cart'}/>;
}
