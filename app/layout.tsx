import type { Metadata } from "next";
import type { ReactNode } from "react";
import Providers from "./components/Providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "LendLoop — borrow tools from neighbours",
  description:
    "A neighbourhood tool-lending board: list tools you own, borrow what you need, and keep track of every loan.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
