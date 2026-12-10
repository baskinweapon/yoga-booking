import type { AsanaDto } from '@yoga/shared';
import { motion } from 'motion/react';
import { useState } from 'react';
import { LotusIcon } from '../../components/ui/Icons';

/** Тёплые градиенты для асан без фото — стабильный по id. */
const GRADIENTS = [
  'linear-gradient(150deg, #e5ebe3 0%, #cfd9cc 55%, #b7c6b4 100%)',
  'linear-gradient(150deg, #f5e6dc 0%, #ebcdb9 55%, #dcae92 100%)',
  'linear-gradient(150deg, #ede8dd 0%, #ddd3c1 55%, #c9bba2 100%)',
  'linear-gradient(150deg, #e6e4ec 0%, #d2cddc 55%, #b9b1c8 100%)',
];

/** Фото асаны с мягким проявлением; без фото — градиент с лотосом и санскритом. */
export function AsanaImage({ asana, className = '', big = false }: { asana: AsanaDto; className?: string; big?: boolean }) {
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState(false);

  if (!asana.imageUrl || broken) {
    return (
      <div
        className={`relative flex flex-col items-center justify-center overflow-hidden text-[#4f5f52] ${className}`}
        style={{ background: GRADIENTS[asana.id % GRADIENTS.length] }}
      >
        <LotusIcon width={big ? 56 : 34} height={big ? 56 : 34} strokeWidth={1.3} className="opacity-70" />
        {big && <span className="mt-3 px-6 text-center font-display text-lg italic opacity-70">{asana.nameSanskrit}</span>}
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-sand ${className}`}>
      <motion.img
        src={asana.imageUrl}
        alt={asana.nameEn}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setBroken(true)}
        initial={false}
        animate={{ opacity: loaded ? 1 : 0, scale: loaded ? 1 : 1.04, filter: loaded ? 'blur(0px)' : 'blur(8px)' }}
        transition={{ duration: 0.5 }}
        className="absolute inset-0 size-full object-cover"
      />
    </div>
  );
}
