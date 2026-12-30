import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

/**
 * Full-screen image preview. Closes on Escape, the close button, or a click
 * outside the image. Rendered in a portal so it is never clipped by a chat
 * bubble or a scroll container.
 */
export default function ImageLightbox({ src, alt = "Shared photo", onClose }) {
  const closeButtonRef = useRef(null);

  useEffect(() => {
    if (!src) return undefined;

    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);
    closeButtonRef.current?.focus();

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [src, onClose]);

  if (!src) return null;

  return createPortal(
    <div
      className="image-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="Enlarged photo"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <button
        ref={closeButtonRef}
        type="button"
        className="image-lightbox-close"
        onClick={onClose}
        aria-label="Close photo preview"
      >
        ×
      </button>
      <img className="image-lightbox-image" src={src} alt={alt} />
    </div>,
    document.body
  );
}
