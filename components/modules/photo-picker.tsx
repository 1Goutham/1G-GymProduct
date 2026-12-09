"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";

const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX = 2 * 1024 * 1024;

/**
 * Round photo picker for forms. The file travels with the form as field `name`
 * (default "photo"); on phones `accept=image/*` offers the camera.
 */
export function PhotoPicker({ id, label, name = "photo" }: { id: string; label: string; name?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const clear = () => {
    if (ref.current) ref.current.value = "";
    setPreview(null);
  };
  const pick = (f: File | undefined) => {
    setErr(null);
    if (!f) return clear();
    if (!TYPES.includes(f.type)) {
      clear();
      return setErr("Use a JPEG, PNG or WebP image");
    }
    if (f.size > MAX) {
      clear();
      return setErr("Photo is over 2 MB — pick a smaller one");
    }
    setPreview(URL.createObjectURL(f));
  };

  return (
    <Field orientation="horizontal" data-invalid={err ? true : undefined}>
      <Button type="button" variant="ghost" className="size-20 shrink-0 rounded-full p-0" onClick={() => ref.current?.click()} aria-label={preview ? "Change photo" : "Add photo"}>
        <Avatar className="size-20">
          {preview && <AvatarImage src={preview} alt="" className="object-cover" />}
          <AvatarFallback>
            <Camera className="size-6 text-muted-foreground" />
          </AvatarFallback>
        </Avatar>
      </Button>
      <div className="flex flex-col gap-1">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <FieldDescription>JPEG, PNG or WebP, up to 2 MB. Tap the circle to choose or take one.</FieldDescription>
        {err && <FieldError>{err}</FieldError>}
        {preview && (
          <Button type="button" variant="link" size="sm" className="h-auto w-fit p-0" onClick={clear}>
            <X data-icon="inline-start" />
            Remove photo
          </Button>
        )}
      </div>
      <input id={id} ref={ref} name={name} type="file" accept={TYPES.join(",")} className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
    </Field>
  );
}
