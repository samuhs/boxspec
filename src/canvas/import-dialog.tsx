import { useEffect, useRef, useState } from "react";
import type { Choice, Listing } from "../server/browse.js";
import { browse, goTo, openDiagram } from "./api.js";
import { CloseDialog, Dialog } from "./dialog.js";
import { Icon } from "./icon-button.js";
import type { NotDone, Session } from "./session.js";

/** Chooses another diagram of this computer, which takes the place of this one on the page. */
export function ImportDialog({ session, onClose }: { session: Session; onClose: () => void }) {
  const [listing, setListing] = useState<Listing>();
  const [problem, setProblem] = useState<string>();
  /** Only one thing is asked for at a time, so an old answer never takes the place of a new one. */
  const [isWaiting, setIsWaiting] = useState(true);
  const place = useRef<HTMLParagraphElement>(null);

  const look = async (folder?: string) => {
    setIsWaiting(true);
    const answer = await browse(folder);
    setIsWaiting(false);
    if (answer.outcome !== "listed") return setProblem(reasonOf(answer));
    setProblem(undefined);
    setListing(answer.listing);
    // The button of the folder is gone, and the keyboard needs a place to go on from.
    if (folder !== undefined) place.current?.focus();
  };
  useEffect(() => void look(), []);

  const open = async (path: string) => {
    setIsWaiting(true);
    setProblem(undefined);
    const why = await openInstead(session, path);
    if (why === undefined) return; // The page is on its way to the other diagram.
    setIsWaiting(false);
    setProblem(why);
  };

  return (
    <Dialog title="Import a project" className="import" onClose={onClose}>
      <CloseDialog />
      <p>Choose a .boxspec.json file to go on editing it. This project is saved first and stays where it is.</p>
      {problem !== undefined && (
        <p className="refusal" role="alert">
          {problem}
        </p>
      )}
      {listing && (
        <div className="import-lists" aria-busy={isWaiting}>
          {listing.recent.length > 0 && (
            <section>
              <h3 id="recent-projects">Recent</h3>
              <ul aria-labelledby="recent-projects">
                {listing.recent.map((file) => (
                  <Entry key={file.path} choice={file} detail={file.path} isDisabled={isWaiting} onChoose={open} />
                ))}
              </ul>
            </section>
          )}
          <section>
            <h3 id="folder-projects">Folder</h3>
            <p className="import-place" ref={place} tabIndex={-1}>
              {listing.folder}
            </p>
            <ul aria-labelledby="folder-projects">
              {listing.parent !== undefined && (
                <Entry
                  choice={{ name: "Folder above", path: listing.parent }}
                  isFolder
                  isDisabled={isWaiting}
                  onChoose={look}
                />
              )}
              {listing.files.map((file) => {
                const isOpen = file.path === listing.current;
                return (
                  <Entry
                    key={file.path}
                    choice={file}
                    detail={isOpen ? "Open now" : undefined}
                    isDisabled={isWaiting || isOpen}
                    onChoose={open}
                  />
                );
              })}
              {listing.folders.map((folder) => (
                <Entry key={folder.path} choice={folder} isFolder isDisabled={isWaiting} onChoose={look} />
              ))}
            </ul>
            {listing.files.length === 0 && (
              <p className="hint">
                No .boxspec.json file here. The texts that Export writes cannot become a drawing again.
              </p>
            )}
          </section>
        </div>
      )}
    </Dialog>
  );
}

interface EntryProps {
  choice: Choice;
  detail?: string;
  isFolder?: boolean;
  isDisabled: boolean;
  onChoose: (path: string) => void;
}

function Entry({ choice: { name, path }, detail, isFolder, isDisabled, onChoose }: EntryProps) {
  return (
    <li>
      <button type="button" disabled={isDisabled} onClick={() => onChoose(path)}>
        <Icon name={isFolder ? "folder" : "file"} />
        <span>
          {name}
          {detail !== undefined && <small>{detail}</small>}
        </span>
      </button>
    </li>
  );
}

/** Says why the page stays with this diagram, or nothing when it goes to the other one. */
async function openInstead(session: Session, path: string): Promise<string | undefined> {
  if (!(await session.saveAll())) {
    return "This project has something that is not in its file. Close this window, save or discard it, and import again.";
  }
  const answer = await openDiagram(path);
  if (answer.outcome !== "opened") return reasonOf(answer);
  goTo(answer.token);
  return undefined;
}

function reasonOf(answer: NotDone): string {
  if (answer.outcome === "refused") return answer.messages.join(" ");
  return answer.outcome === "failed" ? answer.message : "The file was changed outside this page.";
}
