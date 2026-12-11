import type { Metadata } from "next";
import IdeasView from "./view";

export const metadata: Metadata = {
  title: "Ideas",
  description: "Community ideas and roadmap — propose features and vote on what ships next.",
  alternates: { canonical: "/ideas" },
};

export default function IdeasPage() {
  return <IdeasView />;
}
