import { OFFICES, type AudienceKey } from "@/lib/groups";

type Group = { audience: AudienceKey | ""; offices: string[]; countries: string[] };
type Props = { value: Group; change: (part: Partial<Group>) => void; allCountries: { id: string; name: string }[] | null };

const toggle = (list: string[], item: string) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

export function TargetGroup({ value, change, allCountries }: Props) {
  return (
    <>
      <fieldset className="group">
        <legend>Target group: who should vote?</legend>
        <label className="check">
          <input type="radio" name="audience" required checked={value.audience === "BOARD"} onChange={() => change({ audience: "BOARD", offices: [] })} />
          European Board
        </label>
        <label className="check">
          <input type="radio" name="audience" checked={value.audience === "ALL_MEMBERS"} onChange={() => change({ audience: "ALL_MEMBERS", offices: [] })} />
          All members
        </label>
        <label className="check">
          <input type="radio" name="audience" checked={value.audience === "OFFICES"} onChange={() => change({ audience: "OFFICES" })} />
          Only certain officers of the chapters
        </label>
        {/* Always visible, so that everybody sees what is possible. One tick is enough. */}
        <div className="grid offices">
          {Object.entries(OFFICES).map(([key, name]) => (
            <label key={key} className="check">
              <input type="checkbox" checked={value.offices.includes(key)} onChange={() => change({ audience: "OFFICES", offices: toggle(value.offices, key) })} />
              {name}
            </label>
          ))}
        </div>
        {value.audience === "OFFICES" && (
          <p className="hint">
            {value.offices.length === 1 && value.offices[0] === "PRESIDENT"
              ? "One vote per chapter. If the president cannot be reached, the vice president or the secretary is asked."
              : "You can tick more than one."}
          </p>
        )}
      </fieldset>
      {(value.audience === "OFFICES" || value.audience === "ALL_MEMBERS") && (
        <fieldset className="group">
          <legend>Which countries?</legend>
          <p className="hint">Tick nothing to ask all countries. The country of the chapter counts.</p>
          {allCountries ? (
            <div className="grid">
              {allCountries.map(({ id, name }) => (
                <label key={id} className="check">
                  <input type="checkbox" checked={value.countries.includes(id)} onChange={() => change({ countries: toggle(value.countries, id) })} />
                  {name}
                </label>
              ))}
            </div>
          ) : (
            <p className="error">The member database cannot be reached at the moment.</p>
          )}
        </fieldset>
      )}
    </>
  );
}
