import { usePictureAction, useSettingsOfBots, useChatFileBlob, type ChatFilePlace } from "@duckbot/data";
import { CHOOSE_ANOTHER, VENDOR_LABELS, type PictureView } from "@duckbot/domain";
import { ChatPicture, ChatPictures, ErrorCard, PLATFORM, ThreadCard, canCopyPicture, toast } from "@duckbot/ui";
import { useState } from "react";
import { isGone, useBlobUrl } from "./file-content";
import { ChatFilePreview, useFileActions } from "./file-tiles";
import { useChooseModel, useOpenSettings } from "./problem-card";

/** The picture card has one primary action on web (B45 and B46). */
function PictureProblem(props: React.ComponentProps<typeof ErrorCard>) {
  if ((PLATFORM as string) !== "web") {
    return <ErrorCard {...props} />;
  }
  const { title, description, onRetry, retryLabel = "Try again" } = props;
  return (
    <ThreadCard
      title={title}
      description={description}
      {...(onRetry ? { primaryAction: { label: retryLabel, onAction: onRetry } } : {})}
    />
  );
}

const NO_BOTS: readonly string[] = [];

/** The first call comes from the Bot, and `Stop` of the Composer ends it. The next ones come from a button here. */
const isPressed = (picture: PictureView) => picture.attempt > 1;

/** The vendor does not have the Model of the last `Make again`. */
const isStopped = ({ state, message }: PictureView) => state === "ready" && Boolean(message?.endsWith(CHOOSE_ANOTHER));

/** Which vendor gets the words of the User, and the picture of an edit. */
function vendorNote({ vendor, edit, state, message }: PictureView): string | undefined {
  // With a message, the last call failed. The picture is from an earlier one, maybe with another vendor.
  if (!vendor || (state === "ready" && message)) return undefined;
  const name = VENDOR_LABELS[vendor];
  // A Group shows only the finished picture, so the note must still say that the vendor got the picture.
  if (state !== "making") return edit ? `${name} got your picture.` : `Made with ${name}`;
  return edit ? `${name} gets your picture and description.` : `${name} gets your description.`;
}

/**
 * The pictures that a Bot made for one answer (Figma 21.03 B41–B47). `bot`: the slug of the Bot, or `undefined` when it
 * is gone or the conversation is archived. Then only `Download` and `Copy` stay, and nothing offers a new call.
 */
export function MadePictures({
  bot,
  place,
  pictures,
}: {
  bot: string | undefined;
  place: ChatFilePlace;
  pictures: readonly PictureView[];
}) {
  const action = usePictureAction(bot ?? "");
  const openSettings = useOpenSettings();
  const choose = useChooseModel();
  const press = (picture: PictureView, again: boolean) => {
    if (action.isPending) return;
    action.mutate(again ? { id: picture.id, attempt: picture.attempt } : { id: picture.id }, {
      onError: (error) => toast.error(error.message || "That didn't work. Try again."),
    });
  };
  const frames = pictures.filter((p) => p.state === "making" || p.state === "ready");
  // The vendor declined one request for more pictures: that is one card.
  const refused = [
    ...new Map(pictures.flatMap((p) => (p.state === "refused" ? [[p.message, p] as const] : []))).values(),
  ];
  const failed = pictures.filter((p) => p.state === "failed");
  const noModel = bot ? pictures.find((p) => p.state === "no_model") : undefined;
  // With a message, the Bot has an Image Model that does not work: its own, or the one in Settings.
  // `Make again` keeps the earlier picture, so its reason is in a card below.
  const stopped = bot ? frames.find(isStopped)?.message : undefined;
  const settings = useSettingsOfBots(bot && (noModel?.message || stopped) ? [bot] : NO_BOTS)[0]?.data;
  const chooseOther = () => choose("image", settings?.brain.advanced?.image ? bot : undefined);
  return (
    <>
      {frames.length > 0 ? (
        <ChatPictures>
          {frames.map((picture) => (
            <MadePicture
              key={picture.id}
              place={place}
              picture={picture}
              name={frames.length > 1 ? `Picture ${pictures.indexOf(picture) + 1}` : "Picture"}
              small={frames.length > 1}
              {...(bot && picture.state === "ready" ? { onAgain: () => press(picture, true) } : {})}
              {...(bot && picture.state === "making" && isPressed(picture)
                ? { onStop: () => press(picture, false) }
                : {})}
            />
          ))}
        </ChatPictures>
      ) : null}
      {stopped ? (
        <PictureProblem
          title="The image was not made"
          description={stopped}
          retryLabel="Choose Model"
          onRetry={chooseOther}
        />
      ) : null}
      {failed.map((picture) => (
        <PictureProblem
          key={picture.id}
          title="The image was not made"
          description={[
            picture.message ?? "The service did not answer.",
            // An edit sends a picture of the User, so the card also names the vendor.
            ...(picture.edit && picture.vendor ? [`Vendor: ${VENDOR_LABELS[picture.vendor]}.`] : []),
          ].join(" ")}
          {...(bot ? { onRetry: () => press(picture, true) } : {})}
        />
      ))}
      {refused.map((picture) => (
        <PictureProblem
          key={picture.id}
          title="This image can’t be made"
          description={picture.message ?? "Change the description and send it again."}
        />
      ))}
      {noModel ? (
        <ThreadCard
          title="Choose an image Model first"
          description={noModel.message ?? "Your Bots can’t make images yet."}
          primaryAction={{
            label: "Choose Model",
            onAction: noModel.message ? chooseOther : () => openSettings("models"),
          }}
          secondaryAction={{ label: "Not now", onAction: () => press(noModel, false) }}
        />
      ) : null}
    </>
  );
}

function MadePicture({
  place,
  picture,
  name,
  small,
  onAgain,
  onStop,
}: {
  place: ChatFilePlace;
  picture: PictureView;
  name: string;
  small: boolean;
  onAgain?: () => void;
  onStop?: () => void;
}) {
  const { file, width, height, message } = picture;
  const making = picture.state === "making";
  const [shown, setShown] = useState(false);
  const [open, setOpen] = useState(false);
  const { data: blob, error } = useChatFileBlob(place, file?.id ?? "", Boolean(file) && shown);
  const src = useBlobUrl(blob);
  const { save, copy } = useFileActions(file ?? { name, mime: "" });
  return (
    <>
      <ChatPicture
        name={name}
        width={width}
        height={height}
        small={small}
        src={src}
        doing={making ? "Making the image…" : file && !src && !error ? "Loading the image…" : undefined}
        lost={
          error && !src
            ? isGone(error)
              ? "This image isn’t available anymore."
              : "Couldn’t load this image."
            : undefined
        }
        note={vendorNote(picture)}
        problem={making || (onAgain && isStopped(picture)) ? undefined : (message ?? undefined)}
        onShow={() => setShown(true)}
        onOpen={file ? () => setOpen(true) : undefined}
        onDownload={blob && !making ? () => save(blob) : undefined}
        onCopy={blob && !making && canCopyPicture() ? () => copy(blob) : undefined}
        onAgain={onAgain}
        onStop={onStop}
      />
      {open && file ? <ChatFilePreview key={file.id} place={place} file={file} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
