import { LiveConnection } from "./components/live-connection";

/**
 * Everything under /dashboard shares one live connection: it is opened here,
 * once, and survives going from the dashboard to a fruit's page and back.
 */
export default function DashboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      {children}
      <LiveConnection />
    </>
  );
}
