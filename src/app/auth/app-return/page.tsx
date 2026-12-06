import { AppReturn } from "@/components/auth/app-return";

// Loaded inside the app's WebView by the deep link nurumarkets://auth-return?code=… — redeems the code for a session.
export const dynamic = "force-dynamic";

export default async function AppReturnPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  return <AppReturn code={typeof code === "string" ? code : ""} />;
}
