import React, { useEffect, useState } from "react";
import { fetchStudentAvatarBlob } from "../../../api/student";
import { initials } from "../ui/format";

const StudentAvatar: React.FC<{
  name: string;
  hasAvatar?: boolean;
  className: string;
  imageClassName?: string;
}> = ({ name, hasAvatar, className, imageClassName }) => {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    if (!hasAvatar) {
      setSrc(null);
      return;
    }
    fetchStudentAvatarBlob()
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setSrc(null);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [hasAvatar]);

  if (src) {
    return <img src={src} alt="" className={imageClassName || className} />;
  }
  return <span className={className}>{initials(name)}</span>;
};

export default StudentAvatar;
