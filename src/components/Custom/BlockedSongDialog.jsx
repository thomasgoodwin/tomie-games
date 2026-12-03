import { useEffect, useState } from "react";
import {
  Button,
  Combobox,
  Dialog,
  Input,
  Portal,
  useFilter,
  useListCollection,
} from "@chakra-ui/react";
import { apiJson } from "./karaokeApi";

const toItems = (languages) => languages.map((language) => ({ label: language, value: language }));

const LanguageInput = ({ roomCode, demoMode, onChange }) => {
  const { contains } = useFilter({ sensitivity: "base" });
  const { collection, filter, set } = useListCollection({
    initialItems: toItems(["English"]),
    filter: contains,
  });

  useEffect(() => {
    if (demoMode) {
      return;
    }
    apiJson("/directory/languages", { roomCode })
      .then((languages) => set(toItems(languages)))
      .catch(() => {});
  }, [roomCode, demoMode, set]);

  return <Combobox.Root
    collection={collection}
    allowCustomValue
    openOnClick
    onInputValueChange={(e) => {
      onChange(e.inputValue);
      filter(e.reason === "input-change" ? e.inputValue : "");
    }}
  >
    <Combobox.Control>
      <Combobox.Input
        placeholder="Language..."
        backgroundColor="white"
        height="50px"
        color="black"
      />
      <Combobox.IndicatorGroup>
        <Combobox.Trigger />
      </Combobox.IndicatorGroup>
    </Combobox.Control>
    <Combobox.Positioner>
      <Combobox.Content>
        <Combobox.Empty>No match, the typed language will be used</Combobox.Empty>
        {collection.items.map((item) => (
          <Combobox.Item item={item} key={item.value}>
            {item.label}
            <Combobox.ItemIndicator />
          </Combobox.Item>
        ))}
      </Combobox.Content>
    </Combobox.Positioner>
  </Combobox.Root>;
};

const BlockedSongDialog = ({ open, onOpenChange, roomCode, demoMode, onConfirm }) => {
  const [title, setTitle] = useState("");
  const [language, setLanguage] = useState("");
  const canConfirm = title.trim().length >= 3 && language.trim().length > 0;

  return <Dialog.Root
    role="alertdialog"
    motionPreset="slide-in-bottom"
    lazyMount
    unmountOnExit
    open={open}
    onOpenChange={(e) => onOpenChange(e.open)}
  >
    <Portal>
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>Set a Title Manually</Dialog.Title>
          </Dialog.Header>
          <Dialog.Body style={{ display: "flex", flexDirection: "column", gap: ".75rem" }}>
            <p>
              This song is blocked by the karaoke site but can still be played on youtube.
              Please input a name and language and it will be saved in the host's song bank.
            </p>
            <Input
              size="md"
              value={title}
              placeholder="Title..."
              variant="subtle"
              backgroundColor="white"
              height="50px"
              color="black"
              onChange={(e) => setTitle(e.target.value)}
            />
            <LanguageInput roomCode={roomCode} demoMode={demoMode} onChange={setLanguage} />
          </Dialog.Body>
          <Dialog.Footer>
            <Button
              disabled={!canConfirm}
              variant="ghost"
              onClick={() => onConfirm(title.trim(), language.trim())}
            >
              Confirm
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Positioner>
    </Portal>
  </Dialog.Root>;
};

export default BlockedSongDialog;
