import { z } from "zod";

/** The picture of the User (M41). It is as large as one file of a chat. */
export const MAX_ACCOUNT_PICTURE_BYTES = 5 * 1024 * 1024;
export const ACCOUNT_PICTURE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const ACCOUNT_PICTURE_TYPE_TEXT = "Use a PNG, JPEG, or WebP picture.";
export const ACCOUNT_PICTURE_SIZE_TEXT = "Use a picture of 5 MB or less.";

/** All pictures of one User. An account deletion (M42) deletes this folder. */
export const accountPictureFolder = (userId: string) => `pictures/${encodeURIComponent(userId)}/`;
export const accountPictureKey = (userId: string, id: string) => accountPictureFolder(userId) + id;

const PREFIX = "picture:";
/** The value of `user.image` for a picture in storage. */
export const accountPictureRecord = (id: string) => PREFIX + id;
/** `null`: no picture of Duck Bot. A sign-in with Google or GitHub saves the address of its own picture there. */
export function accountPictureId(image: string | null | undefined): string | null {
  if (!image?.startsWith(PREFIX)) return null;
  return z.uuid().safeParse(image.slice(PREFIX.length)).data ?? null;
}
