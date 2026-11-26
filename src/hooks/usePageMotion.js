import { useRef } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { ScrollTrigger } from "gsap/ScrollTrigger";
gsap.registerPlugin(useGSAP, ScrollTrigger);
export default function usePageMotion(key) {
  const scope = useRef(null);
  useGSAP(
    () => {
      const media = gsap.matchMedia();
      media.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(scope.current?.querySelectorAll("[data-reveal]") || [], {
          y: 12,
          opacity: 0,
          duration: 0.42,
          stagger: 0.045,
          clearProps: "all",
          ease: "power2.out",
        });
        scope.current
          ?.querySelectorAll("[data-portrait-motion]")
          .forEach((element) =>
            gsap.from(element, {
              scale: 0.97,
              opacity: 0.65,
              duration: 0.55,
              clearProps: "all",
              scrollTrigger: { trigger: element, start: "top 95%", once: true },
            }),
          );
      });
      return () => media.revert();
    },
    { scope, dependencies: [key], revertOnUpdate: true },
  );
  return scope;
}
