import {PaymentStatus} from '@/components/payment-status';
export const metadata={title:'Статус платежа'};
export default async function Page({searchParams}:{searchParams:Promise<{session?:string}>}){
  const {session}=await searchParams;
  return <PaymentStatus id={typeof session==='string'?session:''}/>;
}
