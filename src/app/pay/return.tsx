// Paystack sends people back to neebo://pay/return?reference=... after checkout.
// The in-app browser usually catches this first; if the app was reopened from the link instead, show the receipt.
import { Redirect, useLocalSearchParams } from 'expo-router';

export default function PayReturn() {
  const { reference, trxref } = useLocalSearchParams<{ reference?: string; trxref?: string }>();
  const id = reference ?? trxref;
  if (!id) return <Redirect href="/pay" />;
  return <Redirect href={{ pathname: '/pay/[id]', params: { id } }} />;
}
