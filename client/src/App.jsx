import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import Landing from "./landing/Landing.jsx";
import Practice from "./Practice.jsx";

// The 3D scene is code-split so the landing content paints immediately.
const Scene = lazy(() => import("./landing/Scene.jsx"));

export default function App() {
  const [view, setView] = useState("landing");
  const [initialScenario, setInitialScenario] = useState(null);

  // Mutable channels into the 3D scene — updated without re-renders.
  const progressRef = useRef({ target: 0 });
  const mouseRef = useRef({ x: 0, y: 0 });

  // Respect users who prefer reduced motion: skip the WebGL scene entirely.
  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    []
  );

  useEffect(() => {
    const onMove = (e) => {
      mouseRef.current = {
        x: (e.clientX / window.innerWidth) * 2 - 1,
        y: (e.clientY / window.innerHeight) * 2 - 1,
      };
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  const startPractice = (scenario = null) => {
    setInitialScenario(scenario);
    setView("practice");
    window.scrollTo(0, 0);
  };

  const goHome = () => {
    setView("landing");
    window.scrollTo(0, 0);
  };

  return (
    <>
      {!reducedMotion && (
        <div className="scene-canvas" aria-hidden>
          <Suspense fallback={null}>
            <Scene progressRef={progressRef} mouseRef={mouseRef} calm={view === "practice"} />
          </Suspense>
        </div>
      )}
      <div className="grain" aria-hidden />
      {view === "landing" ? (
        <Landing onStart={startPractice} progressRef={progressRef} />
      ) : (
        <Practice initialScenario={initialScenario} onHome={goHome} />
      )}
    </>
  );
}
