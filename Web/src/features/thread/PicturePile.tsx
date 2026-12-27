/** Port of UsualUI/Thread/PicturePile.swift: pictures that came together, as one fanned pile. It opens on the first, with the pile's others after it. */
import { Images, LoaderCircle } from "lucide-react";
import { type CSSProperties, useState } from "react";
import {
  fileName,
  useGatewayFile,
  useMediaSource,
} from "@/features/thread/mediaSource";
import {
  type PileSize,
  pictureSize,
  pileLabel,
  pileRoom,
  turnedCards,
} from "@/model/chat/picturePile";
import { watch } from "@/model/watch/watch";
import { cn } from "@/lib/utils";

export function PicturePile({ paths }: { paths: readonly string[] }) {
  const source = useMediaSource();
  const [pixels, setPixels] = useState<PileSize | null>(null);
  const size = pictureSize(pixels);
  const room = pileRoom(size, paths.length);
  const open = () => {
    if (!source) return;
    watch("picture.pile", { n: paths.length });
    if (source.openPile) source.openPile(paths, source.profile);
    else source.openFile({ name: fileName(paths[0]), path: paths[0] });
  };
  return (
    <button
      type="button"
      aria-label={pileLabel(paths.length)}
      aria-description="Opens the first"
      onClick={open}
      className="relative block max-w-full cursor-zoom-in rounded-[14px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      style={{
        width: size.width,
        aspectRatio: `${size.width} / ${size.height}`,
        marginTop: room.above,
        marginBottom: room.below,
      }}
    >
      {turnedCards(paths.length).map((card) => (
        <Card
          key={paths[card.picture]}
          path={paths[card.picture]}
          style={{
            transform: `translate(${card.x}px, ${card.y}px) rotate(${card.degrees}deg)`,
          }}
        />
      ))}
      <Card path={paths[0]} front onPixels={setPixels} />
      <span
        aria-hidden="true"
        className="absolute right-2 bottom-2 flex h-6 min-w-6 items-center gap-1.5 rounded-full bg-black/60 px-2 text-[13px] font-semibold text-white"
      >
        <Images className="size-3" />
        {paths.length}
      </span>
    </button>
  );
}

function Card({
  path,
  front = false,
  style,
  onPixels,
}: {
  path: string;
  front?: boolean;
  style?: CSSProperties;
  onPixels?: (size: PileSize) => void;
}) {
  const { phase } = useGatewayFile(path);
  const name = fileName(path);
  return (
    <span
      style={style}
      className={cn(
        "absolute inset-0 flex items-center justify-center overflow-hidden rounded-[14px] bg-selection",
        front && "border border-border shadow-[0_1px_2px_rgb(0_0_0/0.35)]",
      )}
    >
      {phase.kind === "ready" ? (
        <img
          src={phase.url}
          alt=""
          draggable={false}
          onLoad={(event) =>
            onPixels?.({
              width: event.currentTarget.naturalWidth,
              height: event.currentTarget.naturalHeight,
            })
          }
          className={cn("size-full", front ? "object-contain" : "object-cover")}
        />
      ) : phase.kind === "failed" ? (
        <span
          title={phase.message}
          className="max-w-full truncate px-3 text-[13px] text-secondary-ink"
        >
          {name}
        </span>
      ) : (
        <LoaderCircle className="size-4 animate-spin text-secondary-ink" />
      )}
    </span>
  );
}
