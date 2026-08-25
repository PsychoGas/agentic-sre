import { useEffect } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Nav } from "./Nav";
import { Hero } from "./Hero";
import { Problem } from "./Problem";
import { Pipeline } from "./Pipeline";
import { Demo } from "./Demo";
import { Architecture } from "./Architecture";
import { Footer } from "./Footer";

gsap.registerPlugin(ScrollTrigger);

export function LandingPage() {
  // Re-measure pinned sections once fonts settle.
  useEffect(() => {
    const t = setTimeout(() => ScrollTrigger.refresh(), 400);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="min-h-screen">
      <Nav />
      <Hero />
      <Problem />
      <Pipeline />
      <Demo />
      <Architecture />
      <Footer />
    </div>
  );
}
