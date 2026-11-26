import { useRef } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(useGSAP, ScrollTrigger);
export default function useJudgeStageMotion(contestantId, reducedEffects) {
  const scope = useRef(null);
  useGSAP(
    () => {
      const media = gsap.matchMedia();
      if (!reducedEffects)
        media.add("(prefers-reduced-motion: no-preference)", () => {
          const portrait = scope.current?.querySelector(
            ".judge-stage-portrait",
          );
          if (portrait)
            gsap.fromTo(
              portrait,
              { opacity: 0.4 },
              {
                opacity: 1,
                duration: 0.85,
                ease: "power2.out",
                clearProps: "transform,opacity",
                scrollTrigger: {
                  trigger: scope.current,
                  start: "top bottom",
                  once: true,
                },
              },
            );
          const identity = scope.current?.querySelector(
            ".judge-stage-identity",
          );
          if (identity)
            gsap.from(identity, {
              y: 8,
              opacity: 0,
              duration: 0.4,
              delay: 0.1,
              clearProps: "all",
            });
        });
      return () => media.revert();
    },
    {
      scope,
      dependencies: [contestantId, reducedEffects],
      revertOnUpdate: true,
    },
  );
  return scope;
}
