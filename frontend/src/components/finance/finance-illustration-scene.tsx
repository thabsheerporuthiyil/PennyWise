"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import type { Group } from "three";

function CoinAndGrowth({ compact }: { compact: boolean }) {
  const illustration = useRef<Group>(null);
  const floatingCoin = useRef<Group>(null);
  const [reduceMotion, setReduceMotion] = useState(true);
  const { size } = useThree();

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduceMotion(preference.matches);
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);

  useFrame((state) => {
    if (reduceMotion) return;
    const time = state.clock.elapsedTime;
    if (illustration.current) {
      illustration.current.rotation.y = Math.sin(time * 0.65) * 0.13;
      illustration.current.position.y = Math.sin(time * 1.1) * 0.07;
    }
    if (floatingCoin.current) {
      floatingCoin.current.position.y = 0.76 + Math.sin(time * 1.8) * 0.2;
      floatingCoin.current.rotation.z = -0.5 + Math.sin(time * 1.25) * 0.16;
      floatingCoin.current.rotation.x = 0.35 + Math.sin(time * 0.9) * 0.08;
    }
  });

  const scale = compact ? 0.62 : size.width < 500 ? 0.78 : 1.05;

  return (
    <group ref={illustration} scale={scale} rotation={[-0.08, -0.14, -0.03]}>
      {/* A small stack with a larger coin hovering above it. */}
      <group position={[-0.78, -0.48, 0]}>
        {[0, 1, 2, 3].map((coin) => (
          <mesh castShadow key={coin} position={[0, coin * 0.2, 0]}>
            <cylinderGeometry args={[0.55, 0.55, 0.16, 48]} />
            <meshPhysicalMaterial color={coin % 2 ? "#aeb2ba" : "#d5d8de"} roughness={0.24} metalness={0.72} clearcoat={0.65} />
          </mesh>
        ))}
      </group>
      <group ref={floatingCoin} position={[-0.48, 0.76, 0.06]} rotation={[0.35, 0.15, -0.5]}>
        <mesh castShadow>
          <cylinderGeometry args={[0.58, 0.58, 0.17, 48]} />
          <meshPhysicalMaterial color="#dfe1e5" roughness={0.2} metalness={0.68} clearcoat={0.8} />
        </mesh>
        <mesh position={[0, 0, 0.09]}>
          <cylinderGeometry args={[0.43, 0.43, 0.018, 48]} />
          <meshStandardMaterial color="#bfc3cb" roughness={0.32} metalness={0.48} />
        </mesh>
      </group>

      {/* Three quiet, ascending forms suggest financial progress. */}
      {[
        { x: 0.18, height: 0.58, color: "#777b84" },
        { x: 0.72, height: 0.98, color: "#aeb2ba" },
        { x: 1.26, height: 1.42, color: "#e0e2e6" },
      ].map((bar) => (
        <mesh castShadow key={bar.x} position={[bar.x, -0.56 + bar.height / 2, 0]}>
          <boxGeometry args={[0.34, bar.height, 0.35]} />
          <meshPhysicalMaterial color={bar.color} roughness={0.32} metalness={0.3} clearcoat={0.5} />
        </mesh>
      ))}
      <mesh position={[0.72, -0.61, 0]}>
        <boxGeometry args={[2.05, 0.12, 0.48]} />
        <meshStandardMaterial color="#33363c" roughness={0.42} metalness={0.24} />
      </mesh>
    </group>
  );
}

export function FinanceIllustrationScene({ compact = false }: { compact?: boolean }) {
  return (
    <Canvas camera={{ position: [0, 0.12, 5.8], fov: 38 }} dpr={[1, 1.35]} gl={{ alpha: true, antialias: true, powerPreference: "low-power" }}>
      <ambientLight intensity={1.1} />
      <directionalLight castShadow intensity={2.6} position={[-3, 4, 5]} />
      <pointLight color="#f5f6f8" intensity={18} position={[3, 1.5, 3]} />
      <CoinAndGrowth compact={compact} />
    </Canvas>
  );
}
