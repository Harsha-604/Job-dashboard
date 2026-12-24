import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Applied — Job search dashboard",
  description: "A single place to keep track of job applications across your Gmail accounts.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
