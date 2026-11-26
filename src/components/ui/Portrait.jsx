import { useState } from "react";
import { cn } from "@/lib/utils";
export default function Portrait({ contestant, className, ...props }) {
  const [failedUrl, setFailedUrl] = useState(null);
  const src = contestant?.photo_url;
  return (
    <div className={cn("portrait", className)} {...props}>
      {src && failedUrl !== src ? (
        <img
          src={src}
          alt={contestant.name || "Contestant"}
          onError={() => setFailedUrl(src)}
        />
      ) : (
        <span aria-label={contestant?.name || "Contestant photo unavailable"}>
          {contestant?.name
            ?.split(" ")
            .map((part) => part[0])
            .slice(0, 2)
            .join("") || "MMU"}
        </span>
      )}
    </div>
  );
}
