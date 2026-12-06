import Image from "next/image";

const LIGHT_LOGO = {
  mark: { src: "/logo-mark-light.png", width: 496, height: 278 },
  lockup: { src: "/logo-lockup-light.png", width: 565, height: 417 },
};

/**
 * The brand mark or lockup in both themes; CSS shows the one that matches `data-theme`.
 *
 * @param props.name Which asset: the snake mark or the full lockup.
 * @param props.alt Alternative text; empty when the logo is decorative.
 * @param props.width Rendered width of the dark asset, in pixels.
 * @param props.height Rendered height of the dark asset, in pixels.
 * @returns Both images, one hidden per theme.
 */
export default function ThemedLogo({
  name, alt = "", className, width, height, priority, style,
}: {
  name: "mark" | "lockup"; alt?: string; className?: string;
  width: number; height: number; priority?: boolean; style?: React.CSSProperties;
}) {
  const light = LIGHT_LOGO[name];
  return (
    <>
      <Image src={`/logo-${name}.png`} alt={alt} width={width} height={height} priority={priority} style={style} className={[className, "logo-dark"].filter(Boolean).join(" ")} />
      <Image src={light.src} alt={alt} width={light.width} height={light.height} priority={priority} style={style} className={[className, "logo-light"].filter(Boolean).join(" ")} />
    </>
  );
}
