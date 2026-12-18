import {GameStretch} from "@shared/models/tagging/game-clock-sync.model";
import {TagEvent, TagType} from "@shared/models/tagging/tagging-session.model";

/**
 * Where the puck is, as far as the faceoff and the tags since tell.
 */
export interface PuckState {
  /** The team whose defensive zone the puck is in, or null in the neutral zone or when unknown. */
  zoneTeamId: number | null;
  /** The team last known to have the puck, or null when it's loose or unknown. */
  possessionTeamId: number | null;
}

/** What the guess needs from a tag. */
export interface PossessionTag {
  event: TagEvent;
  type: TagType | null;
  teamId: number | null;
}

/**
 * Follows the puck through a stretch of play, from its faceoff and the tags since, and guesses the team each new event
 * most likely belongs to, so the tagger only presses Tab when the guess is wrong. See "The team is guessed" in
 * docs/tagging-page-plan.md.
 *
 * - An exit is by the team whose defensive zone the puck is in.
 * - An entry is by the team that has the puck, which after an exit is the team that exited.
 * - A retrieval is by the team defending the zone, like after a dump-in.
 */
export class PossessionUtils {

  /** Nothing known: before a faceoff, or without one. */
  public static readonly unknown: PuckState = {zoneTeamId: null, possessionTeamId: null};

  /**
   * The puck after a stretch's faceoff, from its zone and winner: won in a team's own zone, the puck is in that zone
   * with that team, so its exit is next.
   *
   * @param stretch - The stretch being played, or null when the clock isn't synced.
   * @param awayTeamId - The away team.
   * @param homeTeamId - The home team.
   */
  public static afterFaceoff(stretch: GameStretch | null, awayTeamId: number, homeTeamId: number): PuckState {
    const winner = stretch?.faceoffWinnerTeamId;
    const loser = PossessionUtils.otherTeam(winner, awayTeamId, homeTeamId);
    if (winner == null || loser == null) {
      return PossessionUtils.unknown;
    }
    switch (stretch.faceoffZone) {
      case 'D':
        return {zoneTeamId: winner, possessionTeamId: winner};
      case 'O':
        return {zoneTeamId: loser, possessionTeamId: winner};
      default:
        return {zoneTeamId: null, possessionTeamId: winner};
    }
  }

  /**
   * The puck after a tag. A tag without a team tells nothing, so the state stays as it was.
   *
   * @param state - The puck before the tag.
   * @param tag - The tag.
   * @param awayTeamId - The away team.
   * @param homeTeamId - The home team.
   */
  public static apply(state: PuckState, tag: PossessionTag, awayTeamId: number, homeTeamId: number): PuckState {
    const team = tag?.teamId;
    const other = PossessionUtils.otherTeam(team, awayTeamId, homeTeamId);
    if (team == null || other == null) {
      return state;
    }
    switch (tag.event) {
      case 'entry':
        if (tag.type === 'failed') {
          return {zoneTeamId: null, possessionTeamId: other};
        }
        return {zoneTeamId: other, possessionTeamId: tag.type === 'dump' || tag.type === 'chip' ? null : team};
      case 'exit':
        if (tag.type === 'failed') {
          return {zoneTeamId: team, possessionTeamId: other};
        }
        return {zoneTeamId: null, possessionTeamId: tag.type === 'clear' ? null : team};
      case 'retrieval':
        return {zoneTeamId: team, possessionTeamId: tag.type === 'lost' ? other : team};
      default:
        return state;
    }
  }

  /**
   * The team a new event most likely belongs to, or null when there's no telling (a mark never gets one).
   *
   * @param event - The new tag's event.
   * @param state - Where the puck is.
   * @param awayTeamId - The away team.
   * @param homeTeamId - The home team.
   */
  public static guessTeam(event: TagEvent, state: PuckState, awayTeamId: number, homeTeamId: number): number | null {
    const zone = state?.zoneTeamId ?? null;
    const possession = state?.possessionTeamId ?? null;
    switch (event) {
      case 'exit':
      case 'retrieval':
        return zone;
      case 'entry':
        return possession ?? PossessionUtils.otherTeam(zone, awayTeamId, homeTeamId);
      default:
        return null;
    }
  }

  /**
   * The team a new event most likely belongs to, from its stretch's faceoff and the tags made in the stretch so far.
   *
   * @param event - The new tag's event.
   * @param stretch - The stretch being played, or null when the clock isn't synced.
   * @param tags - The stretch's tags so far, in the order they were made.
   * @param awayTeamId - The away team.
   * @param homeTeamId - The home team.
   */
  public static guess(event: TagEvent, stretch: GameStretch | null, tags: PossessionTag[], awayTeamId: number,
                      homeTeamId: number): number | null {
    const state = (tags ?? []).reduce((puck, tag) => PossessionUtils.apply(puck, tag, awayTeamId, homeTeamId),
        PossessionUtils.afterFaceoff(stretch, awayTeamId, homeTeamId));
    return PossessionUtils.guessTeam(event, state, awayTeamId, homeTeamId);
  }

  /**
   * The other team of the game, or null when the team isn't one of its two.
   */
  public static otherTeam(teamId: number | null, awayTeamId: number, homeTeamId: number): number | null {
    if (teamId == null) {
      return null;
    }
    if (teamId === awayTeamId) {
      return homeTeamId;
    }
    return teamId === homeTeamId ? awayTeamId : null;
  }

}
