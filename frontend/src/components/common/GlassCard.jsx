import React, { useRef, useState } from 'react';
import { motion } from 'framer-motion';

export default function GlassCard({
  children,
  className = '',
  tilt = true,
  delay = 0
}) {
  const cardRef = useRef(null);
  const [coords, setCoords] = useState({ x: 50, y: 50, rx: 0, ry: 0, active: false });

  const handleMouseMove = (e) => {
    if (!tilt || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    const rx = ((py - 50) / 50) * -3.5;
    const ry = ((px - 50) / 50) * 3.5;
    setCoords({ x: px, y: py, rx, ry, active: true });
  };

  const handleMouseLeave = () => {
    setCoords((prev) => ({ ...prev, rx: 0, ry: 0, active: false }));
  };

  return (
    <motion.div
      ref={cardRef}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay, ease: [0.22, 1, 0.36, 1] }}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{
        transform: tilt
          ? `perspective(900px) rotateX(${coords.rx}deg) rotateY(${coords.ry}deg)`
          : undefined,
        transition: coords.active ? 'transform 0.08s ease-out' : 'transform 0.35s ease-out'
      }}
      className={`glass-panel relative overflow-hidden rounded-2xl ${className}`}
    >
      {/* Dynamic Cursor Specular Spotlight */}
      {tilt && (
        <div
          className="pointer-events-none absolute inset-0 transition-opacity duration-300"
          style={{
            opacity: coords.active ? 1 : 0,
            background: `radial-gradient(280px circle at ${coords.x}% ${coords.y}%, rgba(34, 211, 238, 0.12), transparent 65%)`
          }}
        />
      )}
      <div className="relative z-10 h-full">{children}</div>
    </motion.div>
  );
}
