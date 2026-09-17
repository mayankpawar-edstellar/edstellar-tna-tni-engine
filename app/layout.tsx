import type { Metadata } from "next";
import "../styles/tokens.css";
import "../styles/globals.css";

export const metadata: Metadata = {
  title: "Edstellar — TNA / TNI Engine",
  description:
    "Single-cycle Training Needs Analysis & Identification engine (Edstellar). Localhost build.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
