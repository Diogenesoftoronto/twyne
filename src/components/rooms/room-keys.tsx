import { component$ } from "@qwik.dev/core";
import { openWorkingRoom, WORKING_ROOMS } from "../../utils/working-rooms";
import { Icon } from "../ui/icon";

/** The doors to the working rooms, on the desk bar beside Write and Proof. */
export const RoomKeys = component$(() => (
  <div class="room-keys" role="group" aria-label="Working rooms">
    {WORKING_ROOMS.map((place) => (
      <button
        key={place.id}
        type="button"
        class="tool-btn room-key"
        aria-label={place.title}
        title={`${place.title}: ${place.purpose}`}
        onClick$={() => openWorkingRoom(place.id)}
      >
        <Icon name={place.icon} size={17} />
      </button>
    ))}
  </div>
));
