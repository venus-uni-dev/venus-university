import { create } from 'zustand'
import { genderOf, PRONOUNS, readerPronounsOf, type ReaderPronouns } from '@shared/gender'
import {
  affectionFor,
  DEFAULT_ROMANCE,
  emptyFlags,
  foldRelationshipEvents,
  observedUpperHalves,
  refreshedFlags,
  romanceOf,
  withMemoryReplaced,
  withBreakPenaltiesStepped,
  withRomanceScenes
} from '@shared/relationship'
import { escapeRegExp } from '@shared/sentences'
import { affectionsOf, type SceneSetup } from '@shared/sceneCreator'
import type { GameReplays } from '@shared/replays'
import { SAVE_SCHEMA_VERSION } from '@shared/saveRules'
import { observedSecretTiers, withSecretTold } from '@shared/secrets'
import { HAPPY_SPARKLE_CHANCE } from '@shared/odds'
import { withFiredEvent } from '@shared/sceneEvents'
import {
  calendarOf,
  charStateOf,
  graduatedAfterOf,
  graduatesOf,
  rehomedTransfers,
  semesterCalendarOf,
  semesterChain,
  semesterOf,
  withTransfers,
  type SemesterCalendar
} from '@shared/semesters'
import { displaySlotsOf, retireCgs } from './stageDisplay'
import {
  chargeAbsences,
  firstReaderIndexOf,
  lastNonReaderIndexOf,
  lineEditable,
  nonReaderCount,
  PORTRAIT_SLOTS,
  rewindTargetOf,
  stageAt,
  stageFactsOf,
  stepStage,
  transcriptIndexOf,
  type StageContext
} from './stageStep'
import type { MemoryEditRow } from './loop/memoryEdit'
import type { StatusModal } from './loop/statusSteps'
import { noNsfwImagesOf, useSettingsStore } from './settingsStore'
import {
  applyStatDeltas,
  DEFAULT_PLAYER_STATS,
  type PlayerStats,
  type StatKey,
  type StatTier
} from '@shared/playerStats'
import { STARTING_MONEY } from '@shared/money'
import {
  emptyTallies,
  talliesAfterActs,
  talliesAfterTokens,
  type ReaderTallies
} from '@shared/tallies'
import { FALLBACK_DORM } from '@shared/dorms'
import {
  giftMemoryCapFor,
  giftMemoryDesc,
  giftReactionOf,
  isMedicine,
  itemDefOf,
  sameLine,
  withGiftMemory,
  withItem,
  withoutItem,
  type GiftReaction,
  type ItemPick
} from '@shared/shop'
import { canDose, withColdCaught, withDose } from '@shared/colds'
import type { GameOverReason } from '@shared/gameOver'
import type { Weather } from '@shared/weather'
import { globalSlotOf, MAX_RAISES, newJobState, RAISE_EVERY } from '@shared/jobs'
import type { ExamPeriod } from '@shared/academics'
import type { DatingPassOutcome } from '@shared/dating'
import { withMilestonesEdited, type EditMilestones } from '@shared/milestoneEdit'
import {
  withCouplesFormed,
  type NpcCouple,
  type NpcFriendship,
  type NpcRelationshipMap,
  type NpcSlotOverlay
} from '@shared/npcRelationships'
import {
  charKeyOf,
  DEFAULT_PLAYER_FIRST_NAMES,
  DEFAULT_PLAYER_LAST_NAME,
  emptyBunnyboard,
  READER_SPEAKER,
  type AppError,
  type BreakupOwed,
  type BunnyboardState,
  type CalendarEvent,
  type CharMemory,
  type ColdCase,
  type ColdPass,
  type CrushHint,
  type ChatMessage,
  type ReceivedGift,
  type RelationshipEvent,
  type SceneEvent,
  type SceneEventsFired,
  type Suspicion,
  type Character,
  type CharInfo,
  type ClassEntry,
  type ClassMeetingRecord,
  type FeedExtras,
  type Gender,
  type RomanceSetting,
  type SocialPost,
  type ClassRecord,
  type AddedClass,
  type BankedTextLedger,
  type BunnybotHandover,
  type DroppedClass,
  type ExamRecord,
  type QuizState,
  type Conversation,
  type ConversationAdvice,
  type PlanAnswer,
  type PlanSnub,
  type GameHistory,
  type GameSave,
  type IntimateAct,
  type PlaythroughRecord,
  type JobState,
  type FormerJob,
  type Transcript,
  type OwnedItem,
  type SceneGift,
  type ShiftSlot,
  type CgLock,
  type CustomCgSlot,
  type OutfitLock,
  type OutfitSet,
  type Position,
  type SceneLine,
  type SpriteRef,
  type SceneState,
  type SceneSummaryMark,
  type SlotRumor,
  type TimeSlot,
  type Transfer,
  type PendingTransfer
} from '@shared/types'

/** The portrait slot count, for the callers that read it off the store. */
export { PORTRAIT_SLOTS }

/** What a character is called before the reader has learned her name. */
export const UNKNOWN_NAME = '???'

/** Whether one first-happy-of-the-turn wins its sparkle. */
function rollsSparkle(rand: () => number): boolean {
  return rand() < HAPPY_SPARKLE_CHANCE
}

/** A transfer being generated from the landing, or the failure that stopped it. */
export interface TransferJob {
  phase: 'generating' | 'failed'
  /** What stopped it; null while it is generating. */
  error: AppError | null
}

/** A scene from the Scene Creator, played outside any playthrough. */
interface CreatedScene {
  setup: SceneSetup
  /** The saved scene a replay was loaded from, and its lines as they were read off disk. */
  replay?: { id: string; transcript: readonly SceneLine[] }
  /** Its last line has been turned: the screen is the save question's, then the creator's. */
  over?: true
}

/** What a created scene projects onto the store; everything else stands at a blank game's. */
export type CreatedSceneFields = Pick<
  GameStoreState,
  | 'date'
  | 'time'
  | 'chars'
  | 'playerFirstName'
  | 'playerLastName'
  | 'playerPronouns'
  | 'stats'
  | 'bio'
  | 'charInfo'
  | 'npcRelationships'
  | 'weather'
  | 'inventory'
  | 'bunnyshopUnlocked'
  | 'romance'
>

/**
 * What a replay from the calendar projects onto the store, out of the game it was opened from;
 * everything else stands at a blank game's.
 */
export type ReplayStayFields = Pick<
  GameStoreState,
  | 'date'
  | 'time'
  | 'chars'
  | 'playerFirstName'
  | 'playerLastName'
  | 'playerPronouns'
  | 'romance'
  | 'charInfo'
  | 'charKeyToId'
  | 'weather'
  | 'calendar'
  | 'semesterIndex'
>

/**
 * What kind of scene is being cast, as `setCast` takes it: the scene-scoped facts the opening
 * classifier verdict decides.
 */
export interface SceneKind {
  /** The class the scene sits in — a `goto_class:` verdict, or an exam. */
  classCode?: string | null
  /** The course a work session is for — a `project:` verdict. */
  projectClass?: string | null
  /** The job a shift belongs to — a `job` verdict. */
  jobId?: string | null
  /** The charId an epilogue goodbye is with — never a verdict at all. */
  farewell?: string | null
  /** The charId whose thread the slot's texting ledger must not read. */
  textLedgerSkip?: string | null
  /**
   * The charIds whose invitation this scene left unanswered: their threads the texting ledger
   * must not read either, and one line each at the ending.
   */
  ignoredInvites?: readonly string[]
  /** The charIds whose ask he put away with No and never texted about: threads the ledger skips. */
  declinedInvites?: readonly string[]
  /** The charIds he turned down by text, whose memory this scene filed. */
  turnedDownInvites?: readonly string[]
  /** Whom this scene's start stood up, cancelled on or rescheduled on: a line each at its end. */
  planSnubs?: readonly PlanSnub[]
  /** The charIds whose vent he left unanswered, whose texting memory this scene filed. */
  ignoredVents?: readonly string[]
  /**
   * The employer whose premises the scene is on because a *character* is working there.
   * Never set beside {@link jobId}.
   */
  visitJobId?: string | null
  /** The stats the shift's rolled gain moves, when the employer has more than one to roll. */
  jobStats?: readonly StatKey[]
  /** Roster charIds the action named without bringing along. */
  mentions?: readonly string[]
  /** Where the classifier set the scene, in its own words. */
  location?: string | null
  /**
   * The scene is somewhere people could see them — the witness roll's input.
   * Absent means public.
   */
  inPublic?: boolean
  /** The secret the scene's one girl tells in it, decided as she is cast. */
  secret?: string | null
  /** The curveball the scene opens on, rolled as it is cast. */
  event?: SceneEvent | null
  /** The present a girl brings him in it, rolled as it is cast. */
  receivedGift?: ReceivedGift | null
  /** Its opening is asked for a totally different take, rolled as it is cast. */
  redraft?: boolean
}

/** The scene-kind facts a `set` writes onto the store, unpacked from one verdict. */
function sceneKindFields(scene: SceneKind | null | undefined) {
  return {
    sceneClass: scene?.classCode ?? null,
    sceneProject: scene?.projectClass ?? null,
    sceneJob: scene?.jobId ?? null,
    sceneFarewell: scene?.farewell ?? null,
    sceneTextLedgerSkip: scene?.textLedgerSkip ?? null,
    sceneIgnoredInvites: [...(scene?.ignoredInvites ?? [])],
    sceneDeclinedInvites: [...(scene?.declinedInvites ?? [])],
    sceneTurnedDown: [...(scene?.turnedDownInvites ?? [])],
    scenePlanSnubs: (scene?.planSnubs ?? []).map((snub) => ({ ...snub })),
    sceneIgnoredVents: [...(scene?.ignoredVents ?? [])],
    sceneVisitJob: scene?.visitJobId ?? null,
    sceneJobStats: [...(scene?.jobStats ?? [])],
    sceneMentions: [...(scene?.mentions ?? [])],
    sceneLocation: scene?.location ?? null,
    sceneInPublic: scene?.inPublic ?? true,
    sceneSecret: scene?.secret ?? null,
    sceneEvent: scene?.event ? { ...scene.event } : null,
    sceneReceivedGift: scene?.receivedGift ? { ...scene.receivedGift } : null,
    sceneRedraft: scene?.redraft === true
  }
}

/**
 * Live game state: persisted `GameSave` fields plus transient playback fields.
 * `gameLoop.ts` drives this store imperatively outside React.
 */
interface GameStoreState {
  /** The playthrough being played; every save this session writes goes into it. */
  playthroughId: string | null
  /** The Scene Creator's scene being played, with no playthrough; null in a game. */
  createdScene: CreatedScene | null
  /**
   * A replay from the calendar being read, with no playthrough to write to while the game it was
   * opened from is held in memory; `over` once its last line has turned. Null in a game.
   */
  replaying: { over?: true } | null
  date: number
  time: TimeSlot
  /** The save's semester, a key of the record's semesters; null in the first. */
  semesterId: string | null
  /** Which semester of the playthrough the save is in, from 0. */
  semesterIndex: number
  /** The on-campus roster of the save's semester. */
  chars: string[]
  /**
   * Every girl who has graduated by this semester, oldest first: loaded and textable, never
   * cast, scheduled or rolled for.
   */
  alumni: string[]
  /** The semester index each graduate graduated at the end of, read off the record's chain. */
  graduatedAfter: Record<string, number>
  /** Who graduates at this semester's ceremony, in roster order (`graduatesOf`). */
  graduating: string[]
  /** The reader's own name, chosen at New Game and fixed for the playthrough. */
  playerFirstName: string
  playerLastName: string
  /** The reader's pronouns, picked beside the name at New Game and fixed for the playthrough. */
  playerPronouns: ReaderPronouns
  /**
   * Which genders the reader may romance, chosen at New Game and fixed for the playthrough: off
   * the record in a game, every gender in a created scene.
   */
  romance: RomanceSetting
  /** The reader's three stats in points; the panel and the prompt derive tiers. Persisted. */
  stats: PlayerStats
  /**
   * The reader's balance in dollars. Persisted, shown as a number, and
   * allowed to go negative — far enough and the playthrough ends.
   */
  money: number
  /**
   * The reader's own words about himself, written at New Game and rewritten on his profile.
   * Persisted; blank where he wrote nothing.
   */
  bio: string
  /**
   * Lifetime counts about the reader — money earned, kisses, nights, shifts worked, moved only
   * in boundary passes so a replay credits each of them once — and the output tokens the cloud
   * writer generated, moved on every cloud reply. Persisted.
   */
  tallies: ReaderTallies
  charInfo: Record<string, CharInfo>
  /** The save's class roster, keyed by class code. Generated once, never changed. */
  classes: Record<string, ClassEntry>
  /**
   * The player's own timetable: `ClassSlot` → class code. Changeable through VenusBot up to
   * the add/drop deadline, fixed after it.
   */
  playerSchedule: Record<number, string>
  /** The playthrough log — every finished scene's summary, by day and slot. Persisted. */
  history: GameHistory
  /** The replay of each finished scene this save can play, by day and slot. Persisted. */
  replays: GameReplays
  /** The Bunnyboard app: conversations, friend requests and badges. Persisted. */
  bunnyboard: BunnyboardState
  /** Plans the reader has made, oldest first. Persisted. */
  events: CalendarEvent[]
  /** The semester's season and the occasions it invented. Read off the record. */
  calendar: SemesterCalendar
  /** The occasions he turned down an invitation to, or let one stand. Persisted. */
  occasionsDeclined: string[]
  /** The part-time job the reader holds, or null. One at a time. */
  job: JobState | null
  /** Job ids he was fired from or quit; those employers do not post again this semester. */
  jobsClosed: string[]
  /** Every employer he has left, by job id. Persisted. */
  formerJobs: Record<string, FormerJob>
  /** What the semesters before this one left on his record; null in the first. Persisted. */
  transcript: Transcript | null
  /** The slots each all-hours employer is not offering this playthrough. */
  jobClosures: Record<string, ShiftSlot[]>
  /** Every slot's sky, read off the record and never rewritten. */
  weather: Weather[]
  /** What the reader has bought and not yet given away. Persisted. */
  inventory: OwnedItem[]
  /** What each of his classes has accumulated, keyed by class code. Persisted. */
  classRecords: Record<string, ClassRecord>
  /** His academic reputation once a whole round of assessments is in. Persisted. */
  gradesStanding: 'good' | 'bad' | null
  /** Whether he has been caught at an expellable offense. Persisted; one-way. */
  expelled: boolean
  /** One-shot guards on the two grade notifications. Persisted. */
  midtermStandingDone: boolean
  finalsScoresShown: boolean
  /** The global slot VenusBot's announcements are delivered through. Persisted. */
  venusThrough: number
  /** The same, for BunnyBot's two clock-owed messages. Persisted. */
  bunnybotThrough: number
  /** Whether the sidebar's two granted apps have been handed over. Persisted; one-way. */
  bunnymapUnlocked: boolean
  bunnyshopUnlocked: boolean
  /** One-shot guards on the five event-triggered bot messages. Persisted. */
  venusJobIntroSent: boolean
  bunnybotTwoTimingTipSent: boolean
  bunnybotSeenTipSent: boolean
  bunnybotContactIntroSent: boolean
  bunnybotFirstPostNudgeSent: boolean
  /** BunnyBot's handovers owed from before its own intro. Persisted. */
  bunnybotDeferred: BunnybotHandover[]
  /** Classes the reader dropped, keyed by code. Persisted; re-enrollment is barred. */
  droppedClasses: Record<string, DroppedClass>
  /** Classes the reader added at add/drop, keyed by code. Persisted. */
  addedClasses: Record<string, AddedClass>
  /** What the roster thinks of each other, keyed by `pairKeyOf`. Persisted. */
  npcRelationships: NpcRelationshipMap
  /** The first time each pair of them became friends, oldest first. Persisted. */
  npcFriendships: NpcFriendship[]
  /** Every time two of them got together, oldest first. Persisted. */
  npcCouples: NpcCouple[]
  /** Who is with whom this slot, stamped with the slot it describes. Persisted. */
  npcOverlay: NpcSlotOverlay | null
  /** What this slot's opening said was going on somewhere. Persisted. */
  slotRumor: SlotRumor | null
  /** Who shared the last finished slot's scene, stamped with it. Persisted. */
  lastSlotCast: { date: number; time: TimeSlot; charIds: string[] } | null
  /** Who has already been out this weekend → that weekend's Saturday. Persisted. */
  weekendOutings: Record<string, number>
  /** The same, per slot, for the one week the rule is per slot. Persisted. */
  outingSlots: Record<string, number>
  /** Who leaves campus for spring break, null until it is settled. Persisted. */
  springBreakAway: string[] | null
  /** The graduate back in town for this fall's Homecoming, null until then or with none. Persisted. */
  homecomingVisitor: string | null
  /** The lovers a hand-set relationship left, waiting on the next opening's texts. Persisted. */
  breakupsOwed: BreakupOwed[]
  /** The feed items belonging to today alone, stamped with it. Persisted. */
  feedExtras: FeedExtras | null
  /** The graduation narration has played. Persisted. */
  graduationSeen: boolean
  /** Who the reader has already said goodbye to. Persisted. */
  farewellsDone: string[]
  /** The graduation picture belongs to this epilogue. Persisted. */
  endingArtWanted: boolean
  /**
   * Who transferred in this semester, in arrival order, with the settled half each arrived with —
   * what the save writes for her in place of the record. Persisted.
   */
  transfers: Transfer[]
  /** The transfers picked and waiting for the next slot boundary to admit them. Persisted. */
  pendingTransfers: PendingTransfer[]
  /**
   * The waiting transfers' character records, keyed by charId — kept out of {@link characters}
   * so nothing reads her before she arrives.
   */
  pendingCharacters: Record<string, Character>
  /** Every transfer being generated from the landing, or its failure, by charId. **Transient.** */
  transferJobs: Record<string, TransferJob>
  /**
   * An ending is waiting on its opening while transfers are still out, so a failure among them is
   * raised at its wait. **Transient.**
   */
  endingAwaitsTransfers: boolean
  /** Full character records for everyone in `chars`, keyed by charId. */
  characters: Record<string, Character>
  /** Derived charKey → charId map for translating LLM boundary values. */
  charKeyToId: Record<string, string>
  /** Currently cast charIds — fixed for the whole scene, not re-classified per turn. */
  cast: string[]
  /** The class code this scene is sitting in, or null when it is not a class scene. */
  sceneClass: string | null
  /** The course this scene's work session is for, or null when it is not one. */
  sceneProject: string | null
  /**
   * The job whose shift this scene is, by jobId, or null when it is not one. Scene-scoped
   * and persisted like {@link sceneClass}; puts the workplace's lorebook paragraph up.
   */
  sceneJob: string | null
  /**
   * The stats the shift's rolled gain moves, empty when the scene is not a shift or the
   * employer has one gain to roll. Scene-scoped and persisted like {@link sceneJob}.
   */
  sceneJobStats: StatKey[]
  /** The charId this scene is a goodbye to, or null when it is not one. */
  sceneFarewell: string | null
  /** The charId the slot's texting ledger skips, or null when it reads every thread. */
  sceneTextLedgerSkip: string | null
  /**
   * The slot's texting-ledger reply once it has landed, keyed on the message set it read; null
   * while the call is out or when nobody texted.
   */
  sceneTextLedger: BankedTextLedger | null
  /**
   * Who this scene stood up by never answering her invitation: the ledger skips their threads
   * too, and the ending says one line about each.
   */
  sceneIgnoredInvites: string[]
  /** Whose ask he put away with No and never texted about before this scene: the ledger skips. */
  sceneDeclinedInvites: string[]
  /**
   * Whom he turned down by text before this scene, whose memories it filed at its start: the
   * ending says one line about each.
   */
  sceneTurnedDown: string[]
  /**
   * Whom this scene's start stood up, cancelled on or rescheduled on a plan with, whose memories
   * it filed: the ending says one line about each.
   */
  scenePlanSnubs: PlanSnub[]
  /**
   * Whose vent he left unanswered before this scene, whose texting memory it filed at its
   * start: the ending says one line about each.
   */
  sceneIgnoredVents: string[]
  /**
   * The employer whose premises this scene is on because a character is working there, or null
   * when it is not one.
   */
  sceneVisitJob: string | null
  /**
   * Who this scene is *about* without their being in it — the classifier's mentioned-only
   * list, resolved to charIds.
   */
  sceneMentions: string[]
  /** Where the classifier said the scene is set; scans the lorebook. */
  sceneLocation: string | null
  /** The scene is somewhere people can see them — the witness roll's input. */
  sceneInPublic: boolean
  /** The secret the scene's one girl tells in it; null when she tells none. */
  sceneSecret: string | null
  /** The curveball the scene opened on; null when it opened on none. */
  sceneEvent: SceneEvent | null
  /** The present a girl brings him in this scene; null when nobody does. */
  sceneReceivedGift: ReceivedGift | null
  /** Whether this scene's opening was asked for a totally different take. */
  sceneRedraft: boolean
  /** When each scene event last fired this semester. Persisted. */
  sceneEventsFired: SceneEventsFired
  /** Cast scenes ended since the last redrafted opening. Persisted. */
  scenesSinceRedraft: number
  /** The reader's last cold this semester, kept once it is over; null before any. Persisted. */
  readerCold: ColdCase | null
  /** Every strain the reader has caught this semester. Persisted. */
  readerColdsHad: number[]
  /** The gifts given so far in this scene, oldest first. */
  sceneGifts: SceneGift[]
  /** The exam being sat this slot, or null when the slot is an ordinary scene. */
  sceneQuiz: QuizState | null
  /** The scene as delivered: the reader's action lines and every reply line, in order. */
  currentSceneTranscript: SceneLine[]
  /**
   * The running summary the last reply came with — the top of {@link sceneSummaries} — or null;
   * promoted to `history` at slot boundary.
   */
  sceneSummary: string | null
  /** The summaries in the order they landed, each with the transcript length it covers up to. */
  sceneSummaries: SceneSummaryMark[]
  /**
   * The scene has said its last word and is playing out its ending. Never captured: the loop
   * writes the ending onto a save itself.
   */
  sceneEnding: boolean
  /**
   * The ending under way is one the player asked for from End scene, which nothing interrupts.
   * Transient, and lowered with {@link sceneEnding}.
   */
  sceneEndedByHand: boolean
  /**
   * True from a scene resolving until its ending is written: the drain parks on it rather than
   * crossing an ending still being paid for. **Transient**, never captured.
   */
  endingInFlight: boolean
  /** The scene-end status sequence has been raised. **Transient** like {@link statusModal}. */
  statusShown: boolean
  /**
   * Bumped by every cut the view lands at once rather than types out: a line {@link rewindLine}
   * steps back to, a line {@link forwardLine} reads again, the shown line {@link editLogLine}
   * rewrites, or the line {@link dropReadPreview} leaves on screen. Transient.
   */
  lineRewound: number
  /**
   * The lowest transcript index a rewrite during the scene's ending reached, or null. The summary
   * marks past it are kept while the ending runs and dropped only if the ending is dropped, so a
   * finished ending files the whole recap and an interjection carries the rewrite verbatim.
   * **Transient** like {@link lineRewound}: never captured, and lost with the edit on a reload,
   * which replays the banked ending's original words anyway.
   */
  endingEditAt: number | null
  /**
   * How many beats past the shown line the reader has already read: the lines a rewind moved back
   * onto the head of {@link pendingLines}, the reader's own among them not counted, plus one for
   * the decision point when the rewind left one. Transient like {@link lineRewound}.
   */
  reread: number
  /** True while the engine is awaiting a player action. */
  awaitingInput: boolean
  /** The ending `beginSlot` opened this slot on, or null while the playthrough still runs. */
  activeGameOver: GameOverReason | null
  /** The graduation picture, as an object URL, once it exists. */
  endingArt: string | null
  /**
   * The object URL of the reader's own picture, or null where he has none. Never persisted:
   * `loop/profilePicture.ts` owns the URL behind it.
   */
  profilePicture: string | null
  /**
   * What the last goodbye said, kept for the log on the menu after the stage that held it is
   * cleared; never written to disk.
   */
  farewellLog: SceneLine[]
  /**
   * That picture is still being made — what the ending's last line and the game-over
   * modal wait on.
   */
  endingArtPending: boolean
  /**
   * The contacts' last posts are still being asked for — what Continue waits on, so the next
   * semester carries them.
   */
  endingPostsPending: boolean
  /** True while a classifier or scene call is in flight. */
  busy: boolean
  /** True while a scene call may still append lines; distinct from `busy`. */
  streaming: boolean
  /** True while the dialogue box is parked waiting for the next streamed line. */
  waitingForLine: boolean
  /** Failed wrap-up error; holds playback at scene end until the modal resolves. */
  closingError: AppError | null
  /** Failed ledger error; holds playback at scene end like `closingError`. */
  ledgerError: AppError | null
  /** Failed texting-ledger error; holds playback at scene end like `ledgerError`. */
  textLedgerError: AppError | null
  /** Failed slot-opening error; the last of the ending calls. */
  introError: AppError | null
  /** Failed player-turn error after rewind; drives retry or reword UI. */
  turnError: AppError | null
  /**
   * Failed classifier error, held while the turn waits inside `classifyAction` for the player to
   * retry or leave. The turn is still in flight: nothing has been rewound.
   */
  classifierError: AppError | null
  /** Text to seed the action input with — a rewind's hand-back of the player's own words. */
  inputDraft: string

  /**
   * The scene-end screen on the stage, if any — the rank-up or one girl's milestones.
   * **Transient**: never captured and never on disk, since nothing is written between
   * the status messages and the boundary, so a reload replays the sequence that raised it.
   */
  statusModal: StatusModal | null

  /**
   * The boundary's memory question while it stands, or null. **Transient** like
   * {@link statusModal} and never written to a save: the boundary is replayed from the ending's
   * save and asks again.
   */
  memoryEdit: readonly MemoryEditRow[] | null

  /** Scene lines not yet reached by playback. Consumed one per advance. */
  pendingLines: SceneLine[]
  /** The line currently on screen, or null before the first advance. */
  currentLine: SceneLine | null
  /** Current background base name, without the `_day`/`_night` suffix. */
  bg: string | null
  /** charIds occupying the three portrait slots, left to right; null = empty. */
  slots: Array<string | null>
  /**
   * Sticky per-character sprite reference, keyed by charId. A
   * {@link Position} sits here in place of an emotion while a CG is on screen.
   */
  emotions: Record<string, SpriteRef>
  /**
   * Which cast members have the full stock set of CGs on disk, by charId. Read at scene start and
   * never persisted.
   */
  cgReady: Record<string, boolean>
  /**
   * Which alternate wardrobes each cast member has fully rendered, by charId. Read and scoped
   * like {@link cgReady}; a partly rendered set does not appear here.
   */
  outfitReady: Record<string, OutfitSet[]>
  /**
   * Which custom CG pairs each cast member has whole on disk, both images, by charId. Read and
   * scoped like {@link cgReady}; a charId absent here has not been read yet.
   */
  customCgReady: Record<string, CustomCgSlot[]>
  /**
   * Which cast members have both room backgrounds on disk, by charId. Read and scoped like
   * {@link cgReady}; a character with only one of the two does not appear here.
   */
  roomReady: Record<string, boolean>
  /** Sticky mirrored-sprite flag, keyed by charId; decided when she is shown. */
  flipped: Record<string, boolean>
  /**
   * charIds who have sat out `DEPARTURE_TURNS` turns off-stage. They stay
   * in `cast` but drop out of every prompt the scene builds from here on.
   */
  departed: string[]
  /**
   * charIds off-stage right now, each mapped to how many drained turns they have sat out — an
   * absence that has not become a departure yet. She is still in the prompts.
   */
  offStage: Record<string, number>
  /**
   * Every line the player has reached this scene, in order — the Chat Log Modal's source.
   * Appended by `advanceLine`.
   */
  sceneLog: SceneLine[]
  /**
   * The player's own hand on the stage, keyed by charId: true for somebody he has shown that
   * the scene has not, false for somebody he has hidden that it has.
   */
  stageOverride: Record<string, boolean>
  /** The bg id the player picked by hand, or null to follow the scene. */
  bgOverride: string | null
  /** Per-character wardrobe locks the player set by hand. */
  outfitLock: Record<string, OutfitLock>
  /** The CG the player put over the whole stage by hand, or null; the model is never told. */
  cgLock: CgLock | null
  /**
   * charIds already written happy since the player's last action — the once-a-turn latch the
   * sparkle is rolled behind. **Transient**: never captured, never persisted, never on disk.
   */
  brightened: string[]
  /**
   * Whether the reader has acted from inside this scene — what a girl's sparkle waits for.
   * **Transient** like {@link brightened}.
   */
  sceneActed: boolean
  /**
   * The sparkle last raised off a girl, keyed by a running count so each raise is a fresh
   * object. **Transient** like {@link brightened}.
   */
  sparkle: { charId: string; key: number } | null

  /**
   * Bumped by every {@link loadSave} (`reset` included) — a session fact, so it survives the
   * reset that always precedes a load. Used as the Game View's key: it forces a remount under the
   * crossing's cover so React state tied to the old save doesn't outlive it.
   */
  loads: number

  /**
   * Hydrates the store from a loaded `GameSave`, the playthrough record it is read against
   * and its resolved characters, the waiting transfers' among them.
   */
  loadSave: (
    save: GameSave,
    record: PlaythroughRecord,
    characters: Record<string, Character>
  ) => void
  /**
   * Hydrates the store for a Scene Creator scene: a blank game holding only what the setup
   * projects, with no playthrough to write to.
   */
  loadCreatedScene: (
    scene: CreatedScene,
    fields: CreatedSceneFields,
    characters: Record<string, Character>
  ) => void
  /** Says the created scene's last line has been turned. */
  markCreatedSceneOver: () => void
  /**
   * Hydrates the store for a replay from the calendar: a blank game holding only what reading
   * the scene again needs, with no playthrough to write to.
   */
  loadReplay: (fields: ReplayStayFields, characters: Record<string, Character>) => void
  /** Says the replay's last line has been turned. */
  markReplayOver: () => void
  /** Names the replay kept for one finished slot. */
  setReplay: (date: number, time: TimeSlot, id: string) => void
  /** Forgets the replay kept for one finished slot, if any. */
  dropReplay: (date: number, time: TimeSlot) => void
  /** Puts a created scene's picked background on the empty stage its opening call reads. */
  seedStageBg: (bg: string) => void
  /** Clears all game state (e.g. on return to main menu). */
  reset: () => void
  setAwaitingInput: (awaiting: boolean) => void
  /** Raises the game over ending latch; called only by `beginSlot`. */
  setActiveGameOver: (reason: GameOverReason | null) => void
  /** Publishes the graduation picture, or takes it away on the way out. */
  setEndingArt: (url: string | null) => void
  setEndingArtPending: (pending: boolean) => void
  setEndingPostsPending: (pending: boolean) => void
  /** Hands the screen the reader's own picture as an object URL, or clears it. */
  setProfilePicture: (url: string | null) => void
  /** Keeps the goodbye that just ended, for the log the menu reads it back from. */
  setFarewellLog: (lines: readonly SceneLine[]) => void
  setBusy: (busy: boolean) => void
  setStreaming: (streaming: boolean) => void
  setWaitingForLine: (waiting: boolean) => void
  setClosingError: (error: AppError | null) => void
  setLedgerError: (error: AppError | null) => void
  setTextLedgerError: (error: AppError | null) => void
  /** Files the slot's landed texting-ledger reply, or clears it. */
  bankTextLedger: (bank: BankedTextLedger | null) => void
  setIntroError: (error: AppError | null) => void
  setTurnError: (error: AppError | null) => void
  setClassifierError: (error: AppError | null) => void
  setInputDraft: (draft: string) => void
  /** Snapshots the current scene for both mid-scene saves and failed-turn rewind. */
  captureScene: () => SceneState | null
  /** Restores a captured scene, playback queue included. */
  restoreScene: (scene: SceneState | null) => void
  /** Raises or drops the scene-end screen; the loop owns which and when. */
  setStatusModal: (modal: StatusModal | null) => void
  /** Raises or drops the boundary's memory question; the loop owns which rows and when. */
  setMemoryEdit: (rows: readonly MemoryEditRow[] | null) => void
  /** Replaces the playback queue with a freshly received scene's lines. */
  setPendingLines: (lines: SceneLine[]) => void
  /** Appends to the tail of the playback queue, as streamed lines arrive. */
  appendPendingLines: (lines: SceneLine[]) => void
  /**
   * Unwinds a discarded preview of `count` lines: off the transcript with every summary that
   * covered one, off the queue's tail, and off the log with the stage folded back for those the
   * player already read. Unread earlier lines stay queued.
   */
  dropReadPreview: (count: number) => void
  /**
   * Sets the scene's cast (charIds) and what kind of scene it is — called once per scene, at
   * the top of a slot.
   */
  setCast: (charIds: string[], scene?: SceneKind) => void
  appendSceneLines: (lines: SceneLine[]) => void
  /**
   * Files the player's submitted action as a `READER_SPEAKER` line, into the transcript and the
   * scene log — never into `pendingLines`. `continues` says whether this action was taken from
   * inside a scene already running, rather than the one that opens it.
   */
  logPlayerAction: (text: string, continues: boolean) => void
  /** Clears the transcript *and* every summary; the two are one unit. */
  clearSceneTranscript: () => void
  /** Files a reply's running summary, covering the transcript up to length `at`. */
  setSceneSummary: (summary: string, at: number) => void
  /**
   * Cuts the lines the player has not reached out of the queue and the transcript alike — never
   * the scene's first action — with every summary that covered one of them, and hands back every
   * gift whose action the cut took.
   */
  truncateUnread: () => void
  /**
   * Cuts the scene to what the player has read: every line a rewind stepped back over read again,
   * the unread lines cut as {@link truncateUnread} cuts them, and a last action no read line
   * answers cut from the transcript and the log, its gift handed back.
   */
  cutToRead: () => void
  /**
   * Steps playback back to the previous line that says something, across the reader's own lines
   * as far as the scene's first reply — in a replay as far as its first line — putting the lines
   * after it back on the queue and the stage back as it stood there. Returns false, changing
   * nothing, when there is no such line.
   */
  rewindLine: () => boolean
  /**
   * Reads the next line a rewind stepped back over again as a cut, passing over the reader's own
   * in front of it. False when none landed: nothing ahead was read before, changing nothing, or
   * the queue ended on his line.
   */
  forwardLine: () => boolean
  /** Spends the beat the reread count held for the decision point, once it is reached. */
  clearReread: () => void
  /**
   * Rewrites `sceneLog[at]`, a reply line, on the log, on its transcript line, and on screen when
   * shown. Every summary covering the line is dropped at once outside an ending; during one they
   * are held for {@link dropEndingEdits} and the lowest index reached is kept as
   * {@link endingEditAt}. Returns the transcript index rewritten, -1 when the transcript holds
   * none, or null, changing nothing, when the line is the reader's, before his first action, a
   * status line, or already says `text`.
   */
  editLogLine: (at: number, text: string) => number | null
  /**
   * Drops the summary marks past {@link endingEditAt} that a rewrite during the ending held back,
   * and clears it. Nothing when no rewrite was made.
   */
  dropEndingEdits: () => void
  /**
   * Leaving the ending also clears {@link endingEditAt}, keeping every mark it held back; `byHand`
   * marks an ending End scene began.
   */
  setSceneEnding: (ending: boolean, byHand?: boolean) => void
  setEndingInFlight: (inFlight: boolean) => void
  setStatusShown: (shown: boolean) => void
  /** Files the running summary under the slot that just finished. */
  commitSceneToHistory: (date: number, time: TimeSlot) => void
  /**
   * Pops the next pending line and applies its `bg`, `action` and `emotion`, passing over the
   * reader's own lines in front of it. Returns false when no line landed: the queue was already
   * empty, or its last line was the reader's.
   */
  advanceLine: () => boolean
  /**
   * Charges every running absence one turn, settling into `departed` whoever has now sat out
   * `DEPARTURE_TURNS`. Called once per turn, at the decision point.
   */
  settleDepartures: () => void
  /**
   * Shows or hides a cast member by hand. Writes {@link stageOverride}, never the scene's
   * own stage.
   */
  toggleStageChar: (charId: string) => void
  /** Picks a background by hand, or null to hand the choice back to the scene. */
  setBgOverride: (bg: string | null) => void
  /** Locks a character's rendered wardrobe, or null to unlock her. */
  setOutfitLock: (charId: string, lock: OutfitLock | null) => void
  /**
   * Puts one CG over the whole stage by hand, or takes it off with null. One lock for the whole
   * scene, so a new one replaces any other.
   */
  setCgLock: (lock: CgLock | null) => void
  /** Clears background, portraits and emotions — the between-scenes state. */
  clearStage: () => void
  /** Advances to the next time slot, rolling `date` forward when night wraps to day. */
  advanceSlot: () => void
  /** Adds a scene's resolved stat movement, flooring each stat at zero. */
  applyStatDeltas: (deltas: PlayerStats) => void
  /** Replaces what the reader says about himself: New Game's answer, and every later rewrite. */
  setBio: (bio: string) => void
  /** Counts a finished scene's kisses and nights into the lifetime tallies. */
  recordActs: (acts: readonly IntimateAct[]) => void
  /** Adds one cloud reply's output tokens to the lifetime tallies. */
  recordTokens: (generated: number) => void
  /** Deducts what a scene cost the reader. No floor: the balance may go negative. */
  spendMoney: (amount: number) => void
  /** Buys one of an item: banks it in the inventory and deducts the price, with no floor. */
  buyItem: (itemId: string, price: number) => void
  /**
   * Hands an item to a character: spends it out of the inventory and files the {@link SceneGift},
   * stamping `repeat` from `charInfo` and earlier gifts this scene, and `at` where its action
   * will land on the transcript.
   */
  giftItem: (charId: string, pick: ItemPick) => GiftReaction
  /** Undoes the newest gift, putting the item back: its turn was abandoned. */
  ungiftItem: () => void
  /** Puts the present a girl brought this scene in his inventory, once. */
  receiveSceneGift: () => void
  /** Files the scene's curveball as fired today — run once at the boundary. */
  commitSceneEvent: () => void
  /** Counts a cast scene's ending towards the next redraft — run once at the boundary. */
  commitRedraftCount: () => void
  /** Folds this scene's gifts into `charInfo` — run once at the boundary. */
  recordGifts: () => void
  /** Files the colds a finished slot passed on — run once at the boundary, and idempotent. */
  applyColdPass: (pass: ColdPass) => void
  /**
   * The reader takes a dose of medicine off `pick`'s line, which ends his cold's stage from the
   * next slot. False, changing nothing, while he has no symptoms or has already had one this slot.
   */
  takeMedicine: (pick: ItemPick) => boolean
  /** Marks his boss as having texted him about this cold. */
  markReaderBossTold: () => void
  /** Empties the scene's gift list at a scene boundary or a slot opening. */
  clearSceneGifts: () => void
  recordMemory: (charId: string, entry: CharMemory) => void
  /**
   * Rewrites every copy of one memory she holds to `next`, or forgets it where `next` is null;
   * a memory she does not hold changes nothing.
   */
  replaceMemory: (charId: string, match: CharMemory, next: CharMemory | null) => void
  /** Keeps the player's notes on her, trimmed; blank ones are dropped rather than stored. */
  setCharNotes: (charId: string, text: string) => void
  /**
   * Applies the milestone boxes that differ between `opened` and `picked` to her entry as the
   * game's own transitions; a girl with no entry is left alone.
   */
  editMilestones: (charId: string, opened: EditMilestones, picked: EditMilestones) => void
  /** Files what this slot's texting left her with, **replacing** the last slot's. */
  setTextMemory: (charId: string, entry: CharMemory) => void
  /** Remembers what the scene-end status lines just told him about her standards. */
  setCrushHint: (charId: string, hint: CrushHint | undefined) => void
  /**
   * Replaces everything she suspects about the reader and the other girls. An empty list leaves
   * her no key at all, and a list she already holds keeps her entry's identity.
   */
  setSuspicions: (charId: string, records: readonly Suspicion[]) => void
  /**
   * Replaces the permanent memories those suspicions turned into; a list she already holds
   * keeps her entry's identity, for the same reason.
   */
  setJealousyMemories: (charId: string, entries: readonly CharMemory[]) => void
  /** Applies the ledger's milestones for one character. */
  applyRelationshipEvents: (charId: string, events: readonly RelationshipEvent[]) => void
  /** Writes the dating pass's replacement entries over the girls it touched. */
  applyDatingSettle: (outcome: DatingPassOutcome) => void
  /** Marks the cast as having met the reader — run once the scene is over. */
  markMet: (charIds: readonly string[]) => void
  /** Files the slot of the week the cast were just run into on, for the map and standing haunts. */
  markSeenAt: (charIds: readonly string[], slot: ShiftSlot) => string[]
  /** Re-derives the affection-driven flags for the cast at scene start. */
  refreshDerivedFlags: (charIds: readonly string[]) => void
  /** Files a crush the ending rolled for her. Latches — a second call is a no-op. */
  setCrush: (charId: string) => void
  /**
   * Steps every girl's new-crush and new-relationship scene count over the boundary, off the
   * entries she crossed it with and who was cast.
   */
  stepRomanceScenes: (
    before: Readonly<Record<string, CharInfo>>,
    charIds: readonly string[]
  ) => void
  /** Steps the break penalty of every girl in `charIds`, the cast, over the boundary. */
  stepBreakPenalties: (charIds: readonly string[]) => void
  /** Records which upper halves of her tiers each girl is in, off her affection today. */
  observeUpperHalves: () => void
  /** Files the secret the scene's one girl told in it as told. */
  tellSceneSecret: () => void
  /** Marks every untold secret whose tier each girl stands in today as reached. */
  observeSecretTiers: () => void

  /**
   * Appends one Bunnyboard message, creating the conversation on first use.
   * `unreadDelta` is 1 for a message that should light the badge, 0 otherwise.
   */
  appendChatMessage: (charId: string, message: ChatMessage, unreadDelta: number) => void
  /** Takes one message out of a conversation by id; the unread count is left alone. */
  removeChatMessage: (charId: string, messageId: string) => void
  /** The player opened the conversation — its unread count clears. */
  markConversationRead: (charId: string) => void
  /** Banks a texting turn's merged recap on the conversation. */
  setConversationSummary: (charId: string, summary: string) => void
  /** Raises, dismisses or clears her unanswered ask-out on the conversation. */
  setPendingHangout: (charId: string, hangout: Conversation['pendingHangout'] | null) => void
  /**
   * Marks the newest text in her thread as the invitation it is, which is what the ask-out
   * cooldowns are counted off. A no-op unless that text is hers and unmarked.
   */
  markInvitation: (charId: string) => void
  /** One more invitation of hers he did not take up. */
  bumpDeclined: (charId: string) => void
  /** He came, so the streak and the memory it owed are gone. */
  resetDeclined: (charId: string) => void
  /** A lover turned down by text, still owed her memory of it. */
  setTurnedDown: (charId: string) => void
  /** Spends the turned-down mark once its memory has been filed. */
  clearTurnedDown: (charId: string) => void
  /** His No or Reschedule to her reminder about a plan, still owed her memory of it. */
  setPlanAnswer: (charId: string, answer: PlanAnswer) => void
  /** Spends the plan answer once the slot's scene start has settled it. */
  clearPlanAnswer: (charId: string) => void
  /** Raises, answers or takes down her vent or question about a crush on the conversation. */
  setAdvice: (charId: string, advice: ConversationAdvice | null) => void
  /** Takes every vent and question about a crush down, answered or not: the boundary's sweep. */
  clearAdvice: () => void
  /** Files the player's outgoing friend request. */
  markRequestSent: (charId: string) => void
  /** Files her incoming friend request and lights the Friends badge. */
  receiveRequest: (charId: string) => void
  /** Drops a pending request (either direction) once it resolves. */
  resolveRequest: (charId: string) => void
  /** The player opened the Friends tab — its badge clears. */
  clearContactsBadge: () => void
  /** She is on the reader's Bunnyboard now, whichever way it happened. */
  setGaveContactInfo: (charId: string) => void
  /**
   * The reader knows her name — the route other than a scene line saying it: accepting a
   * request he sent to somebody whose feed account published it.
   */
  setNameKnown: (charId: string) => void
  /**
   * Raises or clears her block on the reader. Only ever called with `true`: clearing is a
   * milestone and travels through `applyRelationshipEvents`.
   */
  setBlocked: (charId: string, value: boolean) => void
  /** Sets or clears the ignored-invitation mark for one character. */
  setIgnoredInvitation: (charId: string, value: boolean) => void
  /**
   * Retires the one-shot "she recently got a job" injection once a scene has carried it.
   * Idempotent.
   */
  clearNewJobNotice: (charId: string) => void
  /** Files the plans a finished slot produced. Append-only. */
  addEvents: (events: readonly CalendarEvent[]) => void
  /** The player opened the Calendar — every plan on it stops being new. */
  markEventsSeen: () => void
  /** Records who the reader stood up by not spending the slot on this plan. */
  markEventNoShow: (eventId: string, charIds: readonly string[]) => void
  /** Moves one plan to another slot — the one field of an event the player edits. */
  rescheduleEvent: (eventId: string, date: number, time: TimeSlot) => void
  /**
   * The reader was hired. `settledThrough` is the slot he accepted in. An employer he worked
   * for before takes him back on the raises he left with and a clean record.
   */
  takeJob: (jobId: string, shifts: readonly ShiftSlot[], settledThrough: number) => void
  /** Credits one worked shift and pays for it. Returns whether the streak just bought a raise. */
  recordShiftWorked: (slotId: number, pay: number) => boolean
  /** Records a missed shift: one strike, and the raise streak back to zero. */
  recordStrike: (slotId: number) => void
  /** The one setter for the rest of `JobState` — shifts, the excuse, the sweep's mark. */
  updateJob: (patch: Partial<JobState>) => void
  /**
   * Fired or quit: drops the job, files it among his former jobs and closes that employer for
   * the semester — for good where he was fired.
   */
  endJob: (left: 'quit' | 'fired') => void

  /** Files one meeting of one class. Write-once per date: a replayed boundary is inert. */
  recordClassMeeting: (code: string, meeting: ClassMeetingRecord) => void
  /** Files a sat exam's tally. Write-once per period, on the same reasoning. */
  recordExam: (code: string, exam: ExamPeriod, record: ExamRecord) => void
  /**
   * Credits one slot spent working on a project, and what the reader did with it.
   * **Deduped by the slot**: both halves of a day count, a replayed boundary does not.
   */
  recordProjectWork: (
    code: string,
    exam: ExamPeriod,
    date: number,
    time: TimeSlot,
    summary?: string
  ) => void
  /** Freezes an assessment's score, 0–100. Write-once. */
  setClassScore: (code: string, exam: ExamPeriod, score: number, heartTier?: StatTier) => void
  /** Sets the reader's standing, and the one-shot guards on the two notifications. */
  setGradesStanding: (standing: 'good' | 'bad' | null) => void
  /** Latches the expulsion ending's input. One-way — takes no argument. */
  setExpelled: () => void
  setMidtermStandingDone: () => void
  setFinalsScoresShown: () => void
  /** Replaces the player's timetable during add/drop. */
  setPlayerSchedule: (schedule: Record<number, string>) => void
  /**
   * Records classes as dropped, permanently. Idempotent: a code already recorded keeps
   * its `announced` flag.
   */
  recordDroppedClasses: (codes: readonly string[]) => void
  /** Spends the one-shot cast-block line about a dropped class. Idempotent. */
  markDropAnnounced: (code: string) => void
  /** Records classes as added at add/drop. Idempotent, on `recordDroppedClasses`' terms. */
  recordAddedClasses: (codes: readonly string[]) => void
  /** Spends the one-shot CLASS-block line introducing him to an added class. Idempotent. */
  markAddAnnounced: (code: string) => void
  /** Advances VenusBot's delivery watermark. Monotonic, like `settledThrough`. */
  advanceVenusThrough: (slot: number) => void
  /** The same for BunnyBot's. */
  advanceBunnybotThrough: (slot: number) => void
  /** Hands over one of the two granted sidebar apps. One-way and idempotent. */
  unlockBunnymap: () => void
  unlockBunnyshop: () => void
  /** Spends one of the five one-shot bot messages. One-way and idempotent. */
  markVenusJobIntroSent: () => void
  markBunnybotContactIntroSent: () => void
  markBunnybotFirstPostNudgeSent: () => void
  markBunnybotTwoTimingTipSent: () => void
  markBunnybotSeenTipSent: () => void
  /**
   * Holds a BunnyMap handover that fired before BunnyBot introduced itself, and releases the
   * queue once it has. Queueing is a set union.
   */
  queueBunnybotDeferred: (handover: BunnybotHandover) => void
  clearBunnybotDeferred: () => void
  /** Replaces the whole pair map. Written whole: the settle pass folds every pair at once. */
  setNpcRelationships: (relationships: NpcRelationshipMap) => void
  /** Files who is with whom this slot, or clears it. */
  setNpcOverlay: (overlay: NpcSlotOverlay | null) => void
  /** Appends pairs that have just become friends for the first time. Never rewrites one. */
  recordNpcFriendships: (pairs: readonly NpcFriendship[]) => void
  /**
   * Files couples who have just got together: appends each not already logged under its date,
   * and takes the crush on the reader and the friends-with-benefits standing from each of them
   * who is not open. Idempotent.
   */
  recordNpcCouples: (couples: readonly NpcCouple[]) => void
  /** Files what this slot's opening said about somewhere, or clears it. */
  setSlotRumor: (rumor: SlotRumor | null) => void
  /** Files an occasion he was asked to and did not go to. Appends once; a repeat is a no-op. */
  markOccasionDeclined: (occasionId: string) => void
  /**
   * Snapshots the finishing slot's scene cast for the ask-out roll. Must run before
   * the clock or the cast moves — just ahead of `advanceSlot`.
   */
  recordLastSlotCast: () => void
  /**
   * Marks everyone in `charIds` as having been out on the weekend `saturday` belongs to.
   * Idempotent.
   */
  recordWeekendOutings: (charIds: readonly string[], saturday: number) => void
  /** The same for the break week's per-slot record. Idempotent. */
  recordOutingSlots: (charIds: readonly string[], slotId: number) => void
  /** Files who leaves campus for spring break. One-way. */
  setSpringBreakAway: (charIds: readonly string[]) => void
  /** Files the graduate back in town for Homecoming, or that nobody is. */
  setHomecomingVisitor: (charId: string | null) => void
  /** Owes the next slot's opening the breakup texts of these lovers. */
  addBreakupsOwed: (breakups: readonly BreakupOwed[]) => void
  /** Forgets every owed breakup, once an opening has been banked with their texts. */
  clearBreakupsOwed: () => void
  /** Marks the graduation narration played, so a resumed epilogue skips it. */
  markGraduationSeen: () => void
  /** Spends one goodbye off the epilogue's menu. Idempotent. */
  recordFarewell: (charId: string) => void
  /** Claims the graduation picture for this epilogue. Idempotent. */
  markEndingArtWanted: () => void
  /**
   * Takes `charIds` off every plan falling in `[fromDate, toDate)`, dropping a plan nobody is
   * left on.
   */
  withdrawFromEvents: (charIds: readonly string[], fromDate: number, toDate: number) => void
  /** Appends one status update to a character's own feed, oldest first. */
  appendFeedPost: (charId: string, post: SocialPost) => void
  /** Toggles the player's like on one of her posts. Inert for a post that is not there. */
  toggleFeedLike: (charId: string, postId: string) => void
  /** Toggles the player's like on the day's random-student post. */
  toggleRandomPostLike: () => void
  /** Files the day's transient feed items, stamped with the day they belong to. */
  setFeedExtras: (extras: FeedExtras | null) => void
  /** Files the people the Friends tab offers this slot. */
  setSuggestions: (charIds: readonly string[]) => void
  /** Opens an exam, or clears one at the boundary. */
  setSceneQuiz: (quiz: QuizState | null) => void
  /** Banks one answer: advances the index and counts it if it was right. */
  answerQuiz: (correct: boolean) => void
  /** Puts one dealt transfer on the waiting list, her character held beside it. */
  addPendingTransfer: (entry: PendingTransfer, character: Character) => void
  /** Takes one transfer off the waiting list, her character with her. */
  dropPendingTransfer: (charId: string) => void
  /** Files one transfer's generation or its failure, or takes her job away where `job` is null. */
  setTransferJob: (charId: string, job: TransferJob | null) => void
  /** Says whether an ending is waiting on its opening while transfers are out. */
  setEndingAwaitsTransfers: (waiting: boolean) => void
  /**
   * Admits every waiting transfer onto the roster: her entry joined, her settled half filed with
   * the semester's transfers, her classes joined to the catalog, her character loaded; one whose
   * character is gone is dropped. Empties the waiting list. Idempotent.
   */
  admitTransfers: () => void
  /** Projects the persistable subset of state into a `GameSave`-shaped object. */
  toGameSave: () => Omit<GameSave, 'playthroughId' | 'saveId' | 'saveDate'>
}

/** Builds the derived charKey → charId map from a set of resolved characters. */
export function buildCharKeyToId(characters: Record<string, Character>): Record<string, string> {
  const map: Record<string, string> = {}
  for (const character of Object.values(characters)) {
    map[charKeyOf(character.firstName, character.lastName)] = character.charId
  }
  return map
}

/** Whether she already suspects exactly these girls, stamp for stamp and in this order. */
function sameSuspicions(
  held: readonly Suspicion[] | undefined,
  next: readonly Suspicion[]
): boolean {
  if ((held?.length ?? 0) !== next.length) return false
  if (!held) return true
  return held.every(
    (record, index) => record.subject === next[index].subject && record.slot === next[index].slot
  )
}

/** Whether she already remembers exactly these things, in this order and dated the same. */
function sameMemories(
  held: readonly CharMemory[] | undefined,
  next: readonly CharMemory[]
): boolean {
  if ((held?.length ?? 0) !== next.length) return false
  if (!held) return true
  return held.every(
    (entry, index) =>
      entry.desc === next[index].desc &&
      entry.type === next[index].type &&
      entry.date === next[index].date
  )
}

/** One character's `charInfo` entry, rewritten. */
function patchCharInfo(
  state: GameStoreState,
  charId: string,
  next: (existing: CharInfo | undefined) => CharInfo | null
): Partial<GameStoreState> {
  const patched = next(state.charInfo[charId])
  return patched ? { charInfo: { ...state.charInfo, [charId]: patched } } : {}
}

/** The same, one level deeper: `bunnyboard.conversations[charId]`. */
function patchConversation(
  state: GameStoreState,
  charId: string,
  next: (existing: Conversation) => Conversation | null
): Partial<GameStoreState> {
  const patched = next(conversationWith(state.bunnyboard, charId))
  if (!patched) return {}
  return {
    bunnyboard: {
      ...state.bunnyboard,
      conversations: { ...state.bunnyboard.conversations, [charId]: patched }
    }
  }
}

/** The calendar a store holds before any semester is loaded: a spring with nothing invented. */
const NO_CALENDAR: SemesterCalendar = calendarOf('spring', [], {})

/** The entry for a charId the save has none for; the writers must survive one. */
export function blankCharInfo(): CharInfo {
  return {
    memories: [],
    flags: emptyFlags(),
    nameKnown: false,
    year: 1,
    dorm: FALLBACK_DORM,
    major: '',
    schedule: {},
    gifts: []
  }
}

/** The inventory line a gift came off, so taking it back puts it where it was. */
function pickOfGift(gift: SceneGift): ItemPick {
  return { itemId: gift.itemId, ...(gift.from ? { from: { ...gift.from } } : {}) }
}

/** The blank stage: no background, no portraits, no sticky emotions. */
const emptyStage = {
  bg: null,
  slots: Array<string | null>(PORTRAIT_SLOTS).fill(null),
  emotions: {} as Record<string, SpriteRef>,
  flipped: {} as Record<string, boolean>,
  departed: [] as string[],
  offStage: {} as Record<string, number>,
  sceneLog: [] as SceneLine[],
  // The manual display layer is scene-scoped like everything else here.
  stageOverride: {} as Record<string, boolean>,
  bgOverride: null as string | null,
  outfitLock: {} as Record<string, OutfitLock>,
  cgLock: null as CgLock | null,
  // Nobody has been written happy yet and nothing is sparkling: both are scene-scoped too.
  brightened: [] as string[],
  // No action taken from inside this scene yet, and nothing is sparkling: scene-scoped too.
  sceneActed: false,
  sparkle: null as { charId: string; key: number } | null
}

/**
 * What applying a line reads off the store and the settings. The setting is read once per call,
 * and an unloaded settings record reads as off.
 */
export function stageContextOf(state: Omit<StageContext, 'noNsfwImages'>): StageContext {
  return {
    charKeyToId: state.charKeyToId,
    characters: state.characters,
    outfitReady: state.outfitReady,
    noNsfwImages: noNsfwImagesOf(useSettingsStore.getState())
  }
}

/**
 * The summary marks left once the transcript is cut to `length`, with the running summary
 * re-derived off the top one; nothing at all when every mark survives.
 */
export function summariesWithin(
  marks: readonly SceneSummaryMark[],
  length: number
): Partial<Pick<GameStoreState, 'sceneSummaries' | 'sceneSummary'>> {
  const kept = marks.filter((mark) => mark.at <= length)
  if (kept.length === marks.length) return {}
  return { sceneSummaries: kept, sceneSummary: kept[kept.length - 1]?.summary ?? null }
}

/** A blank stage with its own containers — `emptyStage`'s are shared module-scope objects. */
function freshStage(): typeof emptyStage {
  return {
    bg: null,
    slots: Array<string | null>(PORTRAIT_SLOTS).fill(null),
    emotions: {},
    flipped: {},
    departed: [],
    offStage: {},
    sceneLog: [],
    stageOverride: {},
    bgOverride: null,
    outfitLock: {},
    cgLock: null,
    brightened: [],
    sceneActed: false,
    sparkle: null
  }
}

/**
 * Where an interjection taken now cuts the transcript: after the line on screen, and never past
 * the scene's first action — every line after it is a reply's, and a cut taken rewound across a
 * later action takes that action and the turns after it too.
 */
function cutLengthOf(
  state: Pick<GameStoreState, 'currentSceneTranscript' | 'pendingLines'>
): number {
  const transcript = state.currentSceneTranscript
  return Math.max(
    transcript.length - state.pendingLines.length,
    firstReaderIndexOf(transcript) + 1
  )
}

/**
 * Whether a gift has been given this scene that a turn taken from the line on screen keeps: one
 * handed over past a line a rewind stepped back to would be taken back by that turn's cut.
 */
export function giftGivenOf(
  state: Pick<GameStoreState, 'currentSceneTranscript' | 'pendingLines' | 'sceneGifts'>
): boolean {
  const length = cutLengthOf(state)
  return state.sceneGifts.some((gift) => gift.at === undefined || gift.at < length)
}

/**
 * The gifts left once the transcript is cut to `length`, and the inventory with every item whose
 * action the cut took back in it; nothing at all when every gift survives.
 */
function giftsWithin(
  state: GameStoreState,
  length: number
): Partial<Pick<GameStoreState, 'sceneGifts' | 'inventory'>> {
  // A gift without an index is never taken back: nothing says which action handed it over.
  const cut = (gift: SceneGift): boolean => gift.at !== undefined && gift.at >= length
  const taken = state.sceneGifts.filter(cut)
  if (taken.length === 0) return {}
  return {
    sceneGifts: state.sceneGifts.filter((gift) => !cut(gift)),
    inventory: taken.reduce((inventory, gift) => withItem(inventory, pickOfGift(gift)), state.inventory)
  }
}

/**
 * The stage `sceneLog` folds up to. A CG stands only for a lone girl on the stage as displayed,
 * so one the hand ended stays ended.
 */
function foldedStageOf(
  state: GameStoreState,
  sceneLog: readonly SceneLine[]
): Pick<GameStoreState, 'bg' | 'slots' | 'emotions' | 'flipped' | 'offStage' | 'departed'> {
  const ctx = stageContextOf(state)
  const stage = stageAt(sceneLog, ctx)
  const shown = displaySlotsOf(stage.slots, state.stageOverride).filter(
    (id): id is string => Boolean(id)
  )
  const emotions = retireCgs(
    stage.emotions,
    Object.keys(stage.emotions).filter((id) => shown.length !== 1 || shown[0] !== id),
    ctx
  )
  return {
    bg: stage.bg,
    slots: stage.slots,
    emotions,
    flipped: stage.flipped,
    offStage: stage.offStage,
    departed: stage.departed
  }
}

/**
 * What reaching the next pending line sets — popped and shown, its `bg` and actions applied, one
 * fewer beat ahead read — with the reader's lines in front of it logged and charged on the way,
 * a replay's as well. `landed` is false when only his lines were left, and null means the queue
 * was empty.
 */
function nextLineFields(
  state: GameStoreState
): { patch: Partial<GameStoreState>; landed: boolean } | null {
  if (state.pendingLines.length === 0) return null

  // The reader's line on the queue — a replay's, or one a rewind put back — is passed over
  // unshown, and charged as the decision point before it was.
  let queue = state.pendingLines
  let sceneLog = state.sceneLog
  let absences = { offStage: state.offStage, departed: state.departed }
  const reader = (line: SceneLine | undefined): boolean => line?.speaker === READER_SPEAKER
  while (reader(queue[0])) {
    const charged = chargeAbsences(absences.offStage, absences.departed)
    absences = { offStage: charged.offStage, departed: charged.departed }
    sceneLog = [...sceneLog, queue[0]]
    queue = queue.slice(1)
  }

  const [next, ...rest] = queue
  if (!next) return { patch: { pendingLines: [], sceneLog, ...absences }, landed: false }

  // Stage mutations are applied as the line is *reached*, never eagerly on receipt. The setting
  // is read once per line, so a mid-scene toggle cannot split a line's actions.
  const step = stepStage({ ...stageFactsOf(state), ...absences }, next, stageContextOf(state))

  // The first happy face she puts on this turn is worth a coin toss, and a won toss throws
  // sparkles off her — only for somebody the line leaves standing on the stage at that action,
  // never before the reader has acted in the scene, so an opening reply never chimes, and never
  // on a line read before, since `brightened` was emptied at his last action and a face from a
  // reply before it would roll again.
  let brightened = state.brightened
  let sparkle = state.sparkle
  for (const { charId, standing } of step.happyFaces) {
    if (brightened.includes(charId)) continue
    brightened = [...brightened, charId]
    if (state.sceneActed && standing && state.reread === 0 && rollsSparkle(Math.random)) {
      sparkle = { charId, key: (sparkle?.key ?? 0) + 1 }
    }
  }

  // A name is learned from the line that says it, whoever is speaking. Scanned as the line is
  // committed, so the tag on that very line already reads her name.
  let charInfo = state.charInfo
  for (const charId of reader(next) ? [] : state.cast) {
    const info = charInfo[charId]
    const character = state.characters[charId]
    if (!info || info.nameKnown || !character) continue
    if (!namesCharacter(next.text, character.firstName)) continue
    if (charInfo === state.charInfo) charInfo = { ...charInfo }
    charInfo[charId] = { ...info, nameKnown: true }
  }

  // A wardrobe is learned from the line that puts her in it, on the same copy-on-write:
  // first-seen order, and never the same set twice. Her page offers the wardrobes she has been
  // seen in.
  for (const [charId, seen] of step.wardrobesSeen) {
    const info = charInfo[charId]
    if (!info || info.seenOutfits?.includes(seen)) continue
    if (charInfo === state.charInfo) charInfo = { ...charInfo }
    charInfo[charId] = { ...info, seenOutfits: [...(info.seenOutfits ?? []), seen] }
  }

  return {
    patch: {
      pendingLines: rest,
      charInfo,
      currentLine: next,
      ...step.stage,
      brightened,
      sparkle,
      // A line that names a background ends the player's own pick — tested against `undefined`,
      // like the scene's own `bg`.
      bgOverride: next.bg !== undefined ? null : state.bgOverride,
      // Logged as reached, not as received, so the log never spoils a queued line.
      sceneLog: [...sceneLog, next],
      reread: Math.max(0, state.reread - 1)
    },
    landed: true
  }
}

const initialState = {
  playthroughId: null,
  createdScene: null as CreatedScene | null,
  replaying: null as { over?: true } | null,
  date: 0,
  time: 0 as TimeSlot,
  semesterId: null as string | null,
  semesterIndex: 0,
  chars: [] as string[],
  alumni: [] as string[],
  graduatedAfter: {} as Record<string, number>,
  graduating: [] as string[],
  playerFirstName: DEFAULT_PLAYER_FIRST_NAMES.he,
  playerPronouns: 'he' as ReaderPronouns,
  playerLastName: DEFAULT_PLAYER_LAST_NAME,
  romance: DEFAULT_ROMANCE,
  stats: DEFAULT_PLAYER_STATS,
  money: STARTING_MONEY,
  bio: '',
  tallies: emptyTallies(),
  charInfo: {} as Record<string, CharInfo>,
  classes: {} as Record<string, ClassEntry>,
  playerSchedule: {} as Record<number, string>,
  history: {} as GameHistory,
  replays: {} as GameReplays,
  bunnyboard: emptyBunnyboard(),
  events: [] as CalendarEvent[],
  calendar: NO_CALENDAR,
  occasionsDeclined: [] as string[],
  job: null as JobState | null,
  jobsClosed: [] as string[],
  formerJobs: {} as Record<string, FormerJob>,
  transcript: null as Transcript | null,
  jobClosures: {} as Record<string, ShiftSlot[]>,
  weather: [] as Weather[],
  inventory: [] as OwnedItem[],
  classRecords: {} as Record<string, ClassRecord>,
  gradesStanding: null as 'good' | 'bad' | null,
  expelled: false,
  midtermStandingDone: false,
  finalsScoresShown: false,
  venusThrough: -1,
  bunnybotThrough: -1,
  bunnymapUnlocked: false,
  bunnyshopUnlocked: false,
  venusJobIntroSent: false,
  bunnybotContactIntroSent: false,
  bunnybotFirstPostNudgeSent: false,
  bunnybotTwoTimingTipSent: false,
  bunnybotSeenTipSent: false,
  bunnybotDeferred: [] as BunnybotHandover[],
  droppedClasses: {} as Record<string, DroppedClass>,
  addedClasses: {} as Record<string, AddedClass>,
  npcRelationships: {} as NpcRelationshipMap,
  npcFriendships: [] as NpcFriendship[],
  npcCouples: [] as NpcCouple[],
  npcOverlay: null as NpcSlotOverlay | null,
  slotRumor: null as SlotRumor | null,
  lastSlotCast: null as { date: number; time: TimeSlot; charIds: string[] } | null,
  weekendOutings: {} as Record<string, number>,
  outingSlots: {} as Record<string, number>,
  springBreakAway: null as string[] | null,
  homecomingVisitor: null as string | null,
  breakupsOwed: [] as BreakupOwed[],
  feedExtras: null as FeedExtras | null,
  graduationSeen: false,
  farewellsDone: [] as string[],
  endingArtWanted: false,
  transfers: [] as Transfer[],
  pendingTransfers: [] as PendingTransfer[],
  pendingCharacters: {} as Record<string, Character>,
  transferJobs: {} as Record<string, TransferJob>,
  endingAwaitsTransfers: false,
  characters: {} as Record<string, Character>,
  charKeyToId: {} as Record<string, string>,
  cast: [] as string[],
  sceneClass: null as string | null,
  sceneProject: null as string | null,
  sceneJob: null as string | null,
  sceneJobStats: [] as StatKey[],
  sceneFarewell: null as string | null,
  sceneTextLedgerSkip: null as string | null,
  sceneTextLedger: null as BankedTextLedger | null,
  sceneIgnoredInvites: [] as string[],
  sceneDeclinedInvites: [] as string[],
  sceneTurnedDown: [] as string[],
  scenePlanSnubs: [] as PlanSnub[],
  sceneIgnoredVents: [] as string[],
  sceneVisitJob: null as string | null,
  sceneMentions: [] as string[],
  sceneLocation: null as string | null,
  sceneInPublic: true,
  sceneSecret: null as string | null,
  sceneEvent: null as SceneEvent | null,
  sceneReceivedGift: null as ReceivedGift | null,
  sceneRedraft: false,
  sceneEventsFired: {} as SceneEventsFired,
  scenesSinceRedraft: 0,
  readerCold: null as ColdCase | null,
  readerColdsHad: [] as number[],
  sceneGifts: [] as SceneGift[],
  sceneQuiz: null as QuizState | null,
  currentSceneTranscript: [] as SceneLine[],
  sceneSummary: null as string | null,
  sceneSummaries: [] as SceneSummaryMark[],
  sceneEnding: false,
  sceneEndedByHand: false,
  endingInFlight: false,
  statusShown: false,
  lineRewound: 0,
  endingEditAt: null as number | null,
  reread: 0,
  awaitingInput: false,
  activeGameOver: null as GameOverReason | null,
  endingArt: null as string | null,
  profilePicture: null as string | null,
  endingArtPending: false,
  endingPostsPending: false,
  farewellLog: [] as SceneLine[],
  busy: false,
  streaming: false,
  waitingForLine: false,
  closingError: null as AppError | null,
  ledgerError: null as AppError | null,
  textLedgerError: null as AppError | null,
  introError: null as AppError | null,
  turnError: null as AppError | null,
  classifierError: null as AppError | null,
  inputDraft: '',
  statusModal: null as StatusModal | null,
  memoryEdit: null as readonly MemoryEditRow[] | null,
  pendingLines: [] as SceneLine[],
  currentLine: null as SceneLine | null,
  cgReady: {} as Record<string, boolean>,
  outfitReady: {} as Record<string, OutfitSet[]>,
  customCgReady: {} as Record<string, CustomCgSlot[]>,
  roomReady: {} as Record<string, boolean>,
  ...emptyStage
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  ...initialState,
  loads: 0,

  loadSave: (save, record, characters) => {
    // The record read as the semester the save is in, with whoever transferred into it joined on;
    // the services refuse a save whose semester the record does not hold.
    const semester = withTransfers(semesterOf(record, save.semester), save)
    // A waiting transfer whose character is gone is dropped, and one already on the roster is
    // not waiting; the rest are held apart from the roster's characters until they arrive.
    const waitingStill = (entry: PendingTransfer): boolean =>
      characters[entry.charId] !== undefined && !semester.chars.includes(entry.charId)
    const pendingTransfers = rehomedTransfers(
      (save.pendingTransfers ?? []).filter(waitingStill),
      (save.pendingTransfers ?? []).filter((entry) => !waitingStill(entry))
    )
    const waiting = new Set(pendingTransfers.map((entry) => entry.charId))
    const loaded: Record<string, Character> = {}
    const pendingCharacters: Record<string, Character> = {}
    for (const [charId, character] of Object.entries(characters)) {
      if (waiting.has(charId)) pendingCharacters[charId] = character
      else loaded[charId] = character
    }
    set({
      ...initialState,
      loads: get().loads + 1,
      playthroughId: save.playthroughId,
      date: save.date,
      time: save.time,
      semesterId: semester.id ?? null,
      semesterIndex: semester.index,
      chars: semester.chars,
      // A graduate whose character is gone is left out, her save entry kept as it is.
      alumni: semester.alumni.filter((charId) => characters[charId] !== undefined),
      graduatedAfter: graduatedAfterOf(semesterChain(record, save.semester)),
      graduating: graduatesOf(semester),
      playerFirstName: record.playerFirstName,
      playerLastName: record.playerLastName,
      playerPronouns: readerPronounsOf(record),
      // Read leniently: a record from before the setting, or one Quickstart wrote, plays as the
      // default.
      romance: romanceOf(record),
      stats: save.stats,
      money: save.money,
      // Both are younger than the save format, so a playthrough started before them loads blank,
      // and a save written before a tally loads that tally at zero.
      bio: save.bio ?? '',
      tallies: { ...emptyTallies(), ...save.tallies },
      // The two halves rejoined; a save entry with no profile falls back to the blank one,
      // which is what a charId the record never knew about would land on.
      charInfo: Object.fromEntries(
        Object.entries(save.charInfo).map(([charId, state]) => [
          charId,
          { ...blankCharInfo(), ...semester.profiles[charId], ...state }
        ])
      ),
      classes: semester.classes,
      playerSchedule: save.playerSchedule,
      history: save.history,
      // Younger than the save format: a save from before it keeps none.
      replays: save.replays ?? {},
      bunnyboard: save.bunnyboard,
      events: save.events,
      calendar: semesterCalendarOf(semester),
      occasionsDeclined: save.occasionsDeclined ?? [],
      job: save.job,
      jobsClosed: save.jobsClosed,
      formerJobs: save.formerJobs ?? {},
      transcript: save.transcript ?? null,
      jobClosures: semester.jobClosures,
      weather: semester.weather,
      inventory: save.inventory,
      classRecords: save.classRecords,
      gradesStanding: save.gradesStanding,
      expelled: save.expelled,
      midtermStandingDone: save.midtermStandingDone,
      finalsScoresShown: save.finalsScoresShown,
      venusThrough: save.venusThrough,
      bunnybotThrough: save.bunnybotThrough,
      bunnymapUnlocked: save.bunnymapUnlocked,
      bunnyshopUnlocked: save.bunnyshopUnlocked,
      venusJobIntroSent: save.venusJobIntroSent,
      bunnybotContactIntroSent: save.bunnybotContactIntroSent,
      bunnybotFirstPostNudgeSent: save.bunnybotFirstPostNudgeSent,
      bunnybotTwoTimingTipSent: save.bunnybotTwoTimingTipSent,
      bunnybotSeenTipSent: save.bunnybotSeenTipSent ?? false,
      bunnybotDeferred: save.bunnybotDeferred,
      droppedClasses: save.droppedClasses,
      addedClasses: save.addedClasses,
      npcRelationships: save.npcRelationships,
      npcFriendships: save.npcFriendships ?? [],
      npcCouples: save.npcCouples ?? [],
      npcOverlay: save.npcOverlay,
      slotRumor: save.slotRumor ?? null,
      lastSlotCast: save.lastSlotCast,
      weekendOutings: save.weekendOutings,
      outingSlots: save.outingSlots,
      springBreakAway: save.springBreakAway,
      homecomingVisitor: save.homecomingVisitor ?? null,
      breakupsOwed: save.breakupsOwed ?? [],
      sceneEventsFired: save.sceneEventsFired ?? {},
      scenesSinceRedraft: save.scenesSinceRedraft ?? 0,
      readerCold: save.readerCold ?? null,
      readerColdsHad: save.readerColdsHad ?? [],
      feedExtras: save.feedExtras,
      graduationSeen: save.graduationSeen,
      farewellsDone: save.farewellsDone,
      endingArtWanted: save.endingArtWanted,
      // Younger than the save format: a save from before them has none.
      transfers: save.transfers ?? [],
      pendingTransfers,
      pendingCharacters,
      characters: loaded,
      charKeyToId: buildCharKeyToId(loaded),
      ...freshStage()
    })
  },

  loadCreatedScene: (scene, fields, characters) =>
    set({
      ...initialState,
      loads: get().loads + 1,
      ...fields,
      createdScene: scene,
      characters,
      charKeyToId: buildCharKeyToId(characters),
      ...freshStage()
    }),

  markCreatedSceneOver: () =>
    set((state) =>
      state.createdScene && !state.createdScene.over
        ? { createdScene: { ...state.createdScene, over: true } }
        : {}
    ),

  loadReplay: (fields, characters) =>
    set({
      ...initialState,
      loads: get().loads + 1,
      ...fields,
      replaying: {},
      characters,
      ...freshStage()
    }),

  markReplayOver: () =>
    set((state) =>
      state.replaying && !state.replaying.over ? { replaying: { over: true } } : {}
    ),

  setReplay: (date, time, id) =>
    set((state) => ({
      replays: { ...state.replays, [date]: { ...state.replays[date], [time]: id } }
    })),

  dropReplay: (date, time) =>
    set((state) => {
      const day = state.replays[date]
      if (day?.[time] === undefined) return {}
      const { [time]: _dropped, ...rest } = day
      const replays = { ...state.replays }
      if (Object.keys(rest).length > 0) replays[date] = rest
      else delete replays[date]
      return { replays }
    }),

  seedStageBg: (bg) => set({ bg }),

  reset: () => set({ ...initialState, loads: get().loads, ...freshStage() }),

  setAwaitingInput: (awaiting) => set({ awaitingInput: awaiting }),

  setActiveGameOver: (reason) => set({ activeGameOver: reason }),

  setEndingArt: (url) => set({ endingArt: url }),

  setEndingArtPending: (pending) => set({ endingArtPending: pending }),
  setEndingPostsPending: (pending) => set({ endingPostsPending: pending }),

  setProfilePicture: (url) => set({ profilePicture: url }),

  setFarewellLog: (lines) => set({ farewellLog: [...lines] }),

  setBusy: (busy) => set({ busy }),

  setStreaming: (streaming) => set({ streaming }),

  setWaitingForLine: (waiting) => set({ waitingForLine: waiting }),

  setClosingError: (error) => set({ closingError: error }),

  setLedgerError: (error) => set({ ledgerError: error }),
  setTextLedgerError: (error) => set({ textLedgerError: error }),

  bankTextLedger: (bank) => set({ sceneTextLedger: bank }),

  setIntroError: (error) => set({ introError: error }),

  setTurnError: (error) => set({ turnError: error }),

  setClassifierError: (error) => set({ classifierError: error }),

  setInputDraft: (draft) => set({ inputDraft: draft }),

  captureScene: () => {
    const state = get()
    // Nothing on screen, nothing written, nothing queued: the slot has not opened yet. Not keyed
    // on the cast alone — a solo scene has none.
    if (
      state.cast.length === 0 &&
      state.currentSceneTranscript.length === 0 &&
      state.sceneSummary === null &&
      state.pendingLines.length === 0 &&
      state.sceneLog.length === 0 &&
      state.currentLine === null &&
      // An exam has no cast and no transcript, but a null here would write `scene: null` over a
      // paper already paid for.
      state.sceneQuiz === null
    ) {
      return null
    }
    return {
      cast: [...state.cast],
      // Optional on `SceneState`: a field that does not apply to the scene is not written.
      ...(state.sceneClass ? { classCode: state.sceneClass } : {}),
      ...(state.sceneProject ? { projectClass: state.sceneProject } : {}),
      ...(state.sceneJob ? { jobId: state.sceneJob } : {}),
      ...(state.sceneJobStats.length > 0 ? { jobStats: [...state.sceneJobStats] } : {}),
      ...(state.sceneFarewell ? { farewell: state.sceneFarewell } : {}),
      ...(state.sceneTextLedgerSkip ? { textLedgerSkip: state.sceneTextLedgerSkip } : {}),
      ...(state.sceneTextLedger ? { textLedger: { ...state.sceneTextLedger } } : {}),
      ...(state.sceneIgnoredInvites.length > 0
        ? { ignoredInvites: [...state.sceneIgnoredInvites] }
        : {}),
      ...(state.sceneDeclinedInvites.length > 0
        ? { declinedInvites: [...state.sceneDeclinedInvites] }
        : {}),
      ...(state.sceneTurnedDown.length > 0
        ? { turnedDownInvites: [...state.sceneTurnedDown] }
        : {}),
      ...(state.scenePlanSnubs.length > 0
        ? { planSnubs: state.scenePlanSnubs.map((snub) => ({ ...snub })) }
        : {}),
      ...(state.sceneIgnoredVents.length > 0
        ? { ignoredVents: [...state.sceneIgnoredVents] }
        : {}),
      ...(state.sceneVisitJob ? { visitJobId: state.sceneVisitJob } : {}),
      ...(state.sceneMentions.length > 0 ? { mentions: [...state.sceneMentions] } : {}),
      ...(state.sceneLocation ? { location: state.sceneLocation } : {}),
      // Written only when *false*: absent is the classifier's own default.
      ...(state.sceneInPublic ? {} : { inPublic: false }),
      ...(state.sceneSecret ? { secret: state.sceneSecret } : {}),
      ...(state.sceneEvent ? { event: { ...state.sceneEvent } } : {}),
      ...(state.sceneReceivedGift ? { receivedGift: { ...state.sceneReceivedGift } } : {}),
      ...(state.sceneRedraft ? { redraft: true as const } : {}),
      ...(state.sceneGifts.length > 0 ? { gifts: state.sceneGifts.map((g) => ({ ...g })) } : {}),
      ...(state.sceneQuiz
        ? { quiz: { ...state.sceneQuiz, questions: state.sceneQuiz.questions.map((q) => ({ ...q })) } }
        : {}),
      transcript: [...state.currentSceneTranscript],
      summary: state.sceneSummary,
      ...(state.sceneSummaries.length > 0
        ? { summaries: state.sceneSummaries.map((mark) => ({ ...mark })) }
        : {}),
      bg: state.bg,
      slots: [...state.slots],
      emotions: { ...state.emotions },
      flipped: { ...state.flipped },
      departed: [...state.departed],
      offStage: { ...state.offStage },
      // Omitted when the player never laid a hand on the stage.
      ...(Object.keys(state.stageOverride).length > 0
        ? { stageOverride: { ...state.stageOverride } }
        : {}),
      ...(state.bgOverride ? { bgOverride: state.bgOverride } : {}),
      ...(Object.keys(state.outfitLock).length > 0 ? { outfitLock: { ...state.outfitLock } } : {}),
      ...(state.cgLock ? { cgLock: { ...state.cgLock } } : {}),
      sceneLog: [...state.sceneLog],
      currentLine: state.currentLine,
      pendingLines: [...state.pendingLines]
    }
  },

  restoreScene: (scene) =>
    set({
      pendingLines: scene ? [...scene.pendingLines] : [],
      cast: scene ? [...scene.cast] : [],
      ...sceneKindFields(scene),
      sceneTextLedger: scene?.textLedger ? { ...scene.textLedger } : null,
      sceneGifts: (scene?.gifts ?? []).map((g) => ({ ...g })),
      sceneQuiz: scene?.quiz
        ? { ...scene.quiz, questions: scene.quiz.questions.map((q) => ({ ...q })) }
        : null,
      currentSceneTranscript: scene ? [...scene.transcript] : [],
      sceneSummary: scene?.summary ?? null,
      // A save from before the marks has a summary covering nothing its transcript still holds.
      sceneSummaries:
        scene?.summaries?.map((mark) => ({ ...mark })) ??
        (scene?.summary ? [{ at: 0, summary: scene.summary }] : []),
      bg: scene?.bg ?? null,
      slots: scene ? [...scene.slots] : Array<string | null>(PORTRAIT_SLOTS).fill(null),
      emotions: scene ? { ...scene.emotions } : {},
      flipped: scene ? { ...scene.flipped } : {},
      departed: scene ? [...scene.departed] : [],
      offStage: scene ? { ...scene.offStage } : {},
      // The manual layer is omitted from a capture the player never touched.
      stageOverride: { ...(scene?.stageOverride ?? {}) },
      bgOverride: scene?.bgOverride ?? null,
      outfitLock: { ...(scene?.outfitLock ?? {}) },
      cgLock: scene?.cgLock ? { ...scene.cgLock } : null,
      sceneLog: scene ? [...scene.sceneLog] : [],
      currentLine: scene?.currentLine ?? null,
      // Nothing ahead of a restored line counts as read.
      reread: 0
    }),

  setStatusModal: (modal) => set({ statusModal: modal }),

  setMemoryEdit: (rows) => set({ memoryEdit: rows }),

  setPendingLines: (lines) => set({ pendingLines: lines }),

  appendPendingLines: (lines) =>
    set((state) => ({ pendingLines: [...state.pendingLines, ...lines] })),

  dropReadPreview: (count) =>
    set((state) => {
      const transcript = state.currentSceneTranscript
      const kept = Math.max(0, transcript.length - count)
      const queued = Math.min(count, state.pendingLines.length)
      const pendingLines = state.pendingLines.slice(0, state.pendingLines.length - queued)
      const dropped = {
        currentSceneTranscript: transcript.slice(0, kept),
        pendingLines,
        // The beats still ahead that were read before are only those left on the queue.
        reread: Math.min(state.reread, nonReaderCount(pendingLines)),
        ...summariesWithin(state.sceneSummaries, kept)
      }
      // The preview lines the player already read come off the end of the log, once they are
      // matched there by value.
      const read = transcript.slice(kept, Math.max(kept, transcript.length - queued))
      const from = state.sceneLog.length - read.length
      const onLog =
        from >= 0 &&
        read.every((line, i) => {
          const logged = state.sceneLog[from + i]
          return logged.speaker === line.speaker && logged.text === line.text
        })
      if (read.length === 0 || !onLog) return dropped
      const sceneLog = state.sceneLog.slice(0, from)
      return {
        ...dropped,
        sceneLog,
        ...foldedStageOf(state, sceneLog),
        currentLine: sceneLog[lastNonReaderIndexOf(sceneLog)] ?? null,
        lineRewound: state.lineRewound + 1
      }
    }),

  setCast: (charIds, scene) =>
    set({
      cast: charIds,
      ...sceneKindFields(scene),
      // The bank belongs to one scene: every scene start and boundary reset comes through here.
      sceneTextLedger: null
    }),

  appendSceneLines: (lines) =>
    set((state) => ({ currentSceneTranscript: [...state.currentSceneTranscript, ...lines] })),

  logPlayerAction: (text, continues) =>
    set((state) => {
      const line: SceneLine = { speaker: READER_SPEAKER, text }
      return {
        currentSceneTranscript: [...state.currentSceneTranscript, line],
        sceneLog: [...state.sceneLog, line],
        // The head of a turn: every girl is owed her sparkle again.
        brightened: [],
        // A new reply begins, so nothing ahead has been read.
        reread: 0,
        // Latched, never cleared here: once the reader has acted inside the scene, every
        // later action in it still counts, opening line included.
        sceneActed: state.sceneActed || continues
      }
    }),

  clearSceneTranscript: () =>
    set({ currentSceneTranscript: [], sceneSummary: null, sceneSummaries: [] }),

  setSceneSummary: (summary, at) =>
    set((state) => ({
      sceneSummary: summary,
      sceneSummaries: [...state.sceneSummaries, { at, summary }]
    })),

  truncateUnread: () =>
    set((state) => {
      const kept = cutLengthOf(state)
      return {
        currentSceneTranscript: state.currentSceneTranscript.slice(0, kept),
        pendingLines: [],
        reread: 0,
        ...summariesWithin(state.sceneSummaries, kept),
        ...giftsWithin(state, kept)
      }
    }),

  cutToRead: () => {
    while (get().forwardLine()) continue
    get().truncateUnread()
    set((state) => {
      const transcript = state.currentSceneTranscript
      const last = transcript.length - 1
      if (last < 0 || transcript[last].speaker !== READER_SPEAKER) return {}
      const log = state.sceneLog
      return {
        currentSceneTranscript: transcript.slice(0, last),
        sceneLog: log[log.length - 1]?.speaker === READER_SPEAKER ? log.slice(0, -1) : log,
        ...summariesWithin(state.sceneSummaries, last),
        ...giftsWithin(state, last)
      }
    })
  },

  rewindLine: () => {
    const state = get()
    const log = state.sceneLog
    const target = rewindTargetOf(log, state.replaying !== null)
    if (target === -1) return false
    const sceneLog = log.slice(0, target + 1)
    const stepped = log.slice(target + 1)
    set({
      pendingLines: [...stepped, ...state.pendingLines],
      sceneLog,
      currentLine: log[target],
      ...foldedStageOf(state, sceneLog),
      lineRewound: state.lineRewound + 1,
      // The lines stepped back over were read, all but the reader's own, and so was the decision
      // point if it was open.
      reread: state.reread + nonReaderCount(stepped) + (state.awaitingInput ? 1 : 0)
    })
    return true
  },

  forwardLine: () => {
    const state = get()
    if (state.reread === 0) return false
    const next = nextLineFields(state)
    if (!next) return false
    if (!next.landed) {
      set(next.patch)
      return false
    }
    // Re-learning her name and wardrobe over a line read before changes nothing: `nameKnown`,
    // `seenOutfits` and `brightened` are latched, and a rewind never clears them.
    set({ ...next.patch, lineRewound: state.lineRewound + 1 })
    return true
  },

  clearReread: () => set({ reread: 0 }),

  editLogLine: (at, text) => {
    const state = get()
    const log = state.sceneLog
    if (!lineEditable(log, at) || text === log[at].text) return null
    const old = log[at]
    const edited: SceneLine = { ...old, text }
    const sceneLog = log.map((line, i) => (i === at ? edited : line))
    // The transcript line it was delivered as sits as far past the same action on both, matched
    // by value, since a line only the log holds (a landing's opening narration, an ending's
    // goodbyes) finds some other line there and the transcript is kept.
    const transcript = state.currentSceneTranscript
    const tAt = transcriptIndexOf(log, transcript, at)
    const mirror = tAt >= 0 ? transcript[tAt] : undefined
    const mirrored =
      mirror !== undefined && mirror.speaker === old.speaker && mirror.text === old.text
    // The line on screen is the log's last that is not the reader's — the log ends on his while
    // a turn is in flight — and a restored one is a copy, so it is matched by value. Rewriting it
    // is a cut: the new words land whole.
    const current = state.currentLine
    const shown =
      at === lastNonReaderIndexOf(log) &&
      current !== null &&
      current.speaker === old.speaker &&
      current.text === old.text
    set({
      sceneLog,
      // A summary covering the rewritten line is dropped, so the next call reads it verbatim.
      // During the ending the drop waits for an interjection, so an ending that runs out still
      // files the whole recap.
      ...(mirrored
        ? {
            currentSceneTranscript: transcript.map((line, i) => (i === tAt ? edited : line)),
            ...(state.sceneEnding
              ? { endingEditAt: Math.min(state.endingEditAt ?? tAt, tAt) }
              : summariesWithin(state.sceneSummaries, tAt))
          }
        : {}),
      ...(shown ? { currentLine: edited, lineRewound: state.lineRewound + 1 } : {})
    })
    return mirrored ? tAt : -1
  },

  dropEndingEdits: () =>
    set((state) =>
      state.endingEditAt === null
        ? {}
        : { endingEditAt: null, ...summariesWithin(state.sceneSummaries, state.endingEditAt) }
    ),

  setSceneEnding: (ending, byHand = false) =>
    set(
      ending
        ? { sceneEnding: true, sceneEndedByHand: byHand }
        : { sceneEnding: false, sceneEndedByHand: false, endingEditAt: null }
    ),

  setEndingInFlight: (inFlight) => set({ endingInFlight: inFlight }),

  setStatusShown: (shown) => set({ statusShown: shown }),

  commitSceneToHistory: (date, time) =>
    set((state) => {
      if (!state.sceneSummary) return {}
      // The plans the reader stood up this slot go into the summary too, from the events' own
      // `noShow`.
      const stood = state.events
        .filter((event) => event.date === date && event.time === time && event.noShow?.length)
        .map((event) => {
          const names = (event.noShow ?? []).map(
            (charId) => state.characters[charId]?.firstName ?? 'someone'
          )
          return `The reader didn't show up for ${event.title} with ${names.join(', ')}.`
        })

      return {
        history: {
          ...state.history,
          [date]: { ...state.history[date], [time]: [state.sceneSummary, ...stood].join(' ') }
        }
      }
    }),

  advanceLine: () => {
    const next = nextLineFields(get())
    if (!next) return false
    set(next.patch)
    return next.landed
  },

  settleDepartures: () =>
    set((state) => {
      if (Object.keys(state.offStage).length === 0) return {}
      const { offStage, departed, settled } = chargeAbsences(state.offStage, state.departed)
      let stageOverride = state.stageOverride
      let outfitLock = state.outfitLock
      let cgLock = state.cgLock
      for (const charId of settled) {
        // The manual layer does not outlive a departure: her override and locks go too.
        if (charId in stageOverride) {
          if (stageOverride === state.stageOverride) stageOverride = { ...stageOverride }
          delete stageOverride[charId]
        }
        if (charId in outfitLock) {
          if (outfitLock === state.outfitLock) outfitLock = { ...outfitLock }
          delete outfitLock[charId]
        }
        if (cgLock?.charId === charId) cgLock = null
      }
      return { offStage, departed, stageOverride, outfitLock, cgLock }
    }),

  toggleStageChar: (charId) =>
    set((state) => {
      // Read off the displayed stage, written only to `stageOverride`. Hiding by hand opens no
      // absence and starts no departure — the clock belongs to the model's own `hide:`.
      const displayed = displaySlotsOf(state.slots, state.stageOverride)
      const want = !displayed.includes(charId)
      const stageOverride = { ...state.stageOverride }
      const noNsfwImages = noNsfwImagesOf(useSettingsStore.getState())
      const retireCtx = { outfitReady: state.outfitReady, noNsfwImages }

      // Pressing again on a show that never found room cancels it.
      if (stageOverride[charId] === want) {
        delete stageOverride[charId]
        return { stageOverride }
      }
      // A full stage has nowhere to put her: the three slots are the stage.
      if (want && displayed.indexOf(null) === -1) return {}

      // Only disagreements are held: agreeing with the scene deletes the entry.
      if (want === state.slots.includes(charId)) delete stageOverride[charId]
      else stageOverride[charId] = want

      // The same rule the scene's own `show:`/`hide:` keep: a CG is one girl alone, and it
      // ends when the hand puts somebody beside her or takes her away.
      const emotions = want
        ? retireCgs(
            state.emotions,
            displayed.filter((id): id is string => Boolean(id) && id !== charId),
            retireCtx
          )
        : retireCgs(state.emotions, [charId], retireCtx)

      // A manual newcomer mirrors on the same terms `advanceLine` decides it; `flipped` is a
      // rendering fact no prompt reads.
      if (want && !(charId in state.flipped)) {
        const pose = state.characters[charId]?.pose
        if (
          pose &&
          displayed.some((id) => id && id !== charId && state.characters[id]?.pose === pose)
        ) {
          return { stageOverride, emotions, flipped: { ...state.flipped, [charId]: true } }
        }
      }
      return { stageOverride, emotions }
    }),

  setBgOverride: (bg) => set({ bgOverride: bg }),

  setOutfitLock: (charId, lock) =>
    set((state) => {
      const outfitLock = { ...state.outfitLock }
      // Not checked against `outfitReady`: a stale lock degrades in `displaySpriteRef`, not here.
      if (lock) outfitLock[charId] = lock
      else delete outfitLock[charId]
      return { outfitLock }
    }),

  // Not checked against the readiness: a CG known missing is passed over where it is drawn.
  setCgLock: (lock) => set({ cgLock: lock ? { ...lock } : null }),

  clearStage: () =>
    set({
      ...freshStage(),
      pendingLines: [],
      currentLine: null,
      streaming: false,
      waitingForLine: false,
      closingError: null,
      ledgerError: null,
      textLedgerError: null,
      introError: null,
      turnError: null,
      classifierError: null,
      inputDraft: ''
    }),

  advanceSlot: () =>
    set((state) => {
      const nextTime: TimeSlot = state.time === 0 ? 1 : 0
      const nextDate = state.time === 1 ? state.date + 1 : state.date
      return { time: nextTime, date: nextDate }
    }),

  applyStatDeltas: (deltas) =>
    set((state) => ({ stats: applyStatDeltas(state.stats, deltas) })),

  setBio: (bio) => set({ bio }),

  recordActs: (acts) => set((state) => ({ tallies: talliesAfterActs(state.tallies, acts) })),

  recordTokens: (generated) =>
    set((state) => ({ tallies: talliesAfterTokens(state.tallies, generated) })),

  spendMoney: (amount) => set((state) => ({ money: state.money - amount })),

  buyItem: (itemId, price) =>
    set((state) => ({
      inventory: withItem(state.inventory, { itemId }),
      // No affordability check: buying past the debt floor ends the playthrough at the next
      // slot opening, or on the epilogue's next button.
      money: state.money - price
    })),

  giftItem: (charId, pick) => {
    const state = get()
    const { itemId } = pick
    // Her own present going back to her lands badly, whatever she thinks of it.
    const returned = pick.from?.charId === charId
    const medicine = isMedicine(itemId)
    // Medicine she can take for the cold she has, a dose the boundary files; one a slot at most.
    const dose =
      medicine &&
      !state.sceneGifts.some((gift) => gift.charId === charId && gift.dose) &&
      canDose(state.charInfo[charId]?.cold, globalSlotOf(state.date, state.time))
    // Stamped now: once the boundary has folded this gift into `charInfo`, the same question
    // would answer yes about the gift itself. Medicine is never a repeat: a cold is new each time.
    const repeat =
      !medicine &&
      ((state.charInfo[charId]?.gifts ?? []).includes(itemId) ||
        state.sceneGifts.some((gift) => gift.charId === charId && gift.itemId === itemId))
    // The verdict is stamped here and nowhere else: the action line says it out loud. The cap on
    // a present made for the other gender is already in it, ahead of the medicine below.
    const item = itemDefOf(itemId)
    const tasted: GiftReaction = item ? giftReactionOf(item, state.characters[charId], repeat) : 'neutral'
    // Medicine pleases anyone who is sick, whatever their taste, and nobody else.
    const reaction: GiftReaction = returned
      ? 'unimpressed'
      : medicine
        ? dose
          ? tasted === 'loved'
            ? 'loved'
            : 'liked'
          : 'neutral'
        : tasted
    set({
      inventory: withoutItem(state.inventory, pick),
      // The action that hands it over is the next line the transcript takes.
      sceneGifts: [
        ...state.sceneGifts,
        {
          charId,
          itemId,
          repeat,
          reaction,
          at: state.currentSceneTranscript.length,
          ...(pick.from ? { from: { ...pick.from } } : {}),
          ...(returned ? { returned: true as const } : {}),
          ...(dose ? { dose: true as const } : {})
        }
      ]
    })
    return reaction
  },

  ungiftItem: () =>
    set((state) => {
      const last = state.sceneGifts[state.sceneGifts.length - 1]
      if (!last) return {}
      return {
        inventory: withItem(state.inventory, pickOfGift(last)),
        sceneGifts: state.sceneGifts.slice(0, -1)
      }
    }),

  receiveSceneGift: () =>
    set((state) => {
      const gift = state.sceneReceivedGift
      if (!gift || gift.delivered) return {}
      return {
        inventory: withItem(state.inventory, {
          itemId: gift.itemId,
          from: { charId: gift.charId, date: state.date }
        }),
        sceneReceivedGift: { ...gift, delivered: true }
      }
    }),

  commitSceneEvent: () =>
    set((state) => {
      if (!state.sceneEvent) return {}
      const fired = withFiredEvent(state.sceneEventsFired, state.sceneEvent.id, state.date)
      return fired === state.sceneEventsFired ? {} : { sceneEventsFired: fired }
    }),

  commitRedraftCount: () =>
    set((state) => {
      if (state.cast.length === 0) return {}
      // A redrafted scene starts the count over, its own ending the first it holds.
      return { scenesSinceRedraft: state.sceneRedraft ? 1 : state.scenesSinceRedraft + 1 }
    }),

  recordGifts: () =>
    set((state) => {
      if (state.sceneGifts.length === 0) return {}
      const charInfo = { ...state.charInfo }
      const slot = globalSlotOf(state.date, state.time)
      for (const gift of state.sceneGifts) {
        const existing = charInfo[gift.charId] ?? blankCharInfo()
        const item = itemDefOf(gift.itemId)
        const character = state.characters[gift.charId]
        const reaction = gift.reaction
        charInfo[gift.charId] = {
          ...existing,
          // Uncapped: the list never forgets a present.
          gifts: [...(existing.gifts ?? []), gift.itemId],
          // Only what she was glad to get; a present that missed is not a grievance, and a dose of
          // medicine is not a keepsake.
          giftMemories:
            item && !item.medicine && (reaction === 'loved' || reaction === 'liked')
              ? withGiftMemory(
                  existing.giftMemories ?? [],
                  {
                    date: state.date,
                    type: reaction,
                    desc: giftMemoryDesc(item, genderOf(character))
                  },
                  giftMemoryCapFor(character)
                )
              : existing.giftMemories,
          // The dose she took, which ends her cold's stage from the next slot.
          ...(gift.dose && existing.cold ? { cold: withDose(existing.cold, slot) } : {})
        }
      }
      return { charInfo }
    }),

  applyColdPass: (pass) =>
    set((state) => {
      const caught = Object.entries(pass.caught)
      const charInfo = caught.length > 0 ? { ...state.charInfo } : state.charInfo
      for (const [charId, cold] of caught) {
        charInfo[charId] = withColdCaught(charInfo[charId] ?? blankCharInfo(), cold)
      }
      if (!pass.reader) return caught.length > 0 ? { charInfo } : {}
      const reader = withColdCaught(
        { cold: state.readerCold ?? undefined, coldsHad: state.readerColdsHad },
        pass.reader
      )
      return { charInfo, readerCold: pass.reader, readerColdsHad: [...(reader.coldsHad ?? [])] }
    }),

  takeMedicine: (pick) => {
    const state = get()
    const slot = globalSlotOf(state.date, state.time)
    const cold = state.readerCold
    if (!cold || !isMedicine(pick.itemId) || !canDose(cold, slot)) return false
    if (!state.inventory.some((entry) => sameLine(entry, pick))) return false
    set({ inventory: withoutItem(state.inventory, pick), readerCold: withDose(cold, slot) })
    return true
  },

  markReaderBossTold: () =>
    set((state) =>
      state.readerCold && !state.readerCold.bossTold
        ? { readerCold: { ...state.readerCold, bossTold: true } }
        : {}
    ),

  clearSceneGifts: () => set({ sceneGifts: [] }),

  recordMemory: (charId, entry) =>
    set((state) =>
      patchCharInfo(state, charId, (info = blankCharInfo()) => ({
        ...info,
        // Every memory is kept; the prompts and affection read their own newest few.
        memories: [...info.memories, entry]
      }))
    ),

  replaceMemory: (charId, match, next) =>
    set((state) =>
      patchCharInfo(state, charId, (info) => (info ? withMemoryReplaced(info, match, next) : null))
    ),

  setCharNotes: (charId, text) =>
    set((state) =>
      patchCharInfo(state, charId, (info) => {
        const notes = text.trim()
        if (!info || (info.notes ?? '') === notes) return null
        if (notes === '') {
          const { notes: _cleared, ...rest } = info
          return rest
        }
        return { ...info, notes }
      })
    ),

  // The transitions live in `shared/milestoneEdit`, beside the rule the modal keeps.
  editMilestones: (charId, opened, picked) =>
    set((state) =>
      patchCharInfo(state, charId, (info) =>
        info
          ? withMilestonesEdited(
              info,
              opened,
              picked,
              state.date,
              genderOf(state.characters[charId])
            )
          : null
      )
    ),

  setCrush: (charId) =>
    set((state) =>
      patchCharInfo(state, charId, (info) => {
        // Nobody is invented. Null on a girl who already has one keeps her `CharInfo`'s object
        // identity, so a replayed boundary is free.
        if (!info) return null
        const flags = info.flags ?? emptyFlags()
        if (flags.hasCrush) return null
        return { ...info, flags: { ...flags, hasCrush: true } }
      })
    ),

  // The step lives in `shared/relationship`, shared with the ending's projection.
  stepRomanceScenes: (before, charIds) =>
    set((state) => {
      const charInfo = withRomanceScenes(before, state.charInfo, charIds)
      return charInfo === state.charInfo ? {} : { charInfo }
    }),

  // The step lives in `shared/relationship`, shared with the ending's projection.
  stepBreakPenalties: (charIds) =>
    set((state) => {
      const charInfo = withBreakPenaltiesStepped(state.charInfo, charIds)
      return charInfo === state.charInfo ? {} : { charInfo }
    }),

  observeUpperHalves: () =>
    set((state) => {
      let charInfo = state.charInfo
      for (const charId of [...state.chars, ...state.alumni]) {
        const info = charInfo[charId]
        if (!info) continue
        const affection = affectionFor(info, state.date, state.characters[charId])
        const upperHalves = observedUpperHalves(info.upperHalves, affection)
        // An entry nothing moved keeps its identity.
        if (upperHalves === info.upperHalves) continue
        if (charInfo === state.charInfo) charInfo = { ...charInfo }
        charInfo[charId] = { ...info, upperHalves }
      }
      return charInfo === state.charInfo ? {} : { charInfo }
    }),

  // The move lives in `shared/secrets`, shared with the ending's projection.
  tellSceneSecret: () =>
    set((state) => {
      const charInfo = withSecretTold(state.charInfo, state.cast, state.sceneSecret)
      return charInfo === state.charInfo ? {} : { charInfo }
    }),

  observeSecretTiers: () =>
    set((state) => {
      let charInfo = state.charInfo
      for (const charId of [...state.chars, ...state.alumni]) {
        const info = charInfo[charId]
        if (!info?.secrets) continue
        const affection = affectionFor(info, state.date, state.characters[charId])
        const secrets = observedSecretTiers(info.secrets, affection)
        // An entry nothing moved keeps its identity.
        if (secrets === info.secrets) continue
        if (charInfo === state.charInfo) charInfo = { ...charInfo }
        charInfo[charId] = { ...info, secrets }
      }
      return charInfo === state.charInfo ? {} : { charInfo }
    }),

  setSuspicions: (charId, records) =>
    set((state) =>
      patchCharInfo(state, charId, (info = blankCharInfo()) => {
        // Null on a list she already holds keeps her `CharInfo`'s object identity, so a
        // replayed boundary writing the same records costs nothing.
        if (records.length === 0) {
          if (info.suspicions === undefined) return null
          const { suspicions: _emptied, ...rest } = info
          return rest
        }
        if (sameSuspicions(info.suspicions, records)) return null
        return { ...info, suspicions: [...records] }
      })
    ),

  setJealousyMemories: (charId, entries) =>
    set((state) =>
      patchCharInfo(state, charId, (info = blankCharInfo()) =>
        sameMemories(info.jealousyMemories, entries)
          ? null
          : { ...info, jealousyMemories: [...entries] }
      )
    ),

  setTextMemory: (charId, entry) =>
    set((state) =>
      patchCharInfo(state, charId, (info = blankCharInfo()) => ({ ...info, textMemory: entry }))
    ),

  setCrushHint: (charId, hint) =>
    set((state) =>
      patchCharInfo(state, charId, (info = blankCharInfo()) => ({ ...info, crushHint: hint }))
    ),

  // The fold lives in `shared/relationship`, shared with the ending's projection.
  applyRelationshipEvents: (charId, events) =>
    set((state) =>
      patchCharInfo(state, charId, (info = blankCharInfo()) =>
        foldRelationshipEvents(info, events, state.date, genderOf(state.characters[charId]))
      )
    ),

  // The pass lives in `shared/dating`, shared with the ending's projection.
  applyDatingSettle: (outcome) =>
    set((state) =>
      Object.keys(outcome.charInfo).length === 0
        ? {}
        : { charInfo: { ...state.charInfo, ...outcome.charInfo } }
    ),

  markMet: (charIds) =>
    set((state) => {
      const charInfo = { ...state.charInfo }
      for (const charId of charIds) {
        const existing = charInfo[charId] ?? blankCharInfo()
        const flags = existing.flags ?? emptyFlags()
        if (flags.hasMet) continue
        charInfo[charId] = {
          ...existing,
          flags: { ...flags, hasMet: true },
          // Oldest thing she knows about the reader, so it goes in front.
          memories: [
            firstImpression(existing.memories, state.date, genderOf(state.characters[charId])),
            ...existing.memories
          ]
        }
      }
      return { charInfo }
    }),

  markSeenAt: (charIds, slot) => {
    const state = get()
    const charInfo = { ...state.charInfo }
    // Whoever this hour was genuinely new for — what earns the reader BunnyMap.
    const added: string[] = []
    for (const charId of charIds) {
      const existing = charInfo[charId] ?? blankCharInfo()
      const seen = existing.metSlots ?? []
      // A set union, kept ascending, so a replayed boundary writes the same bytes.
      if (seen.includes(slot)) continue
      charInfo[charId] = { ...existing, metSlots: [...seen, slot].sort((a, b) => a - b) }
      added.push(charId)
    }
    if (added.length > 0) set({ charInfo })
    return added
  },

  refreshDerivedFlags: (charIds) =>
    set((state) => {
      const charInfo = { ...state.charInfo }
      for (const charId of charIds) {
        const existing = charInfo[charId]
        if (!existing) continue
        // A created scene's affection is the disposition it was set at, not its memories'.
        const affection = state.createdScene
          ? (affectionsOf(state.createdScene.setup)[charId] ?? 0)
          : affectionFor(existing, state.date, state.characters[charId])
        const flags = refreshedFlags(existing.flags ?? emptyFlags(), affection)
        if (flags === existing.flags) continue
        charInfo[charId] = { ...existing, flags }
      }
      return { charInfo }
    }),

  appendChatMessage: (charId, message, unreadDelta) =>
    set((state) =>
      patchConversation(state, charId, (chat) => ({
        ...chat,
        messages: [...chat.messages, message],
        unread: chat.unread + unreadDelta
      }))
    ),

  removeChatMessage: (charId, messageId) =>
    set((state) =>
      patchConversation(state, charId, (chat) =>
        chat.messages.some((message) => message.id === messageId)
          ? { ...chat, messages: chat.messages.filter((message) => message.id !== messageId) }
          : null
      )
    ),

  markConversationRead: (charId) =>
    set((state) =>
      patchConversation(state, charId, (chat) => (chat.unread === 0 ? null : { ...chat, unread: 0 }))
    ),

  setConversationSummary: (charId, summary) =>
    set((state) => patchConversation(state, charId, (chat) => ({ ...chat, summary }))),

  setPendingHangout: (charId, hangout) =>
    set((state) =>
      patchConversation(state, charId, (chat) => {
        const next: Conversation = { ...chat }
        if (hangout) next.pendingHangout = hangout
        else delete next.pendingHangout
        return next
      })
    ),

  markInvitation: (charId) =>
    set((state) =>
      patchConversation(state, charId, (chat) => {
        const last = chat.messages[chat.messages.length - 1]
        if (!last || last.sender !== 'contact' || last.invite) return null
        const messages = [...chat.messages]
        messages[messages.length - 1] = { ...last, invite: true }
        return { ...chat, messages }
      })
    ),

  bumpDeclined: (charId) =>
    set((state) =>
      patchConversation(state, charId, (chat) => ({ ...chat, declined: (chat.declined ?? 0) + 1 }))
    ),

  resetDeclined: (charId) =>
    set((state) =>
      patchConversation(state, charId, (chat) => {
        if (chat.declined === undefined && chat.turnedDown === undefined) return null
        const next: Conversation = { ...chat }
        delete next.declined
        delete next.turnedDown
        return next
      })
    ),

  setTurnedDown: (charId) =>
    set((state) =>
      patchConversation(state, charId, (chat) =>
        chat.turnedDown ? null : { ...chat, turnedDown: true }
      )
    ),

  clearTurnedDown: (charId) =>
    set((state) =>
      patchConversation(state, charId, (chat) => {
        if (!chat.turnedDown) return null
        const next: Conversation = { ...chat }
        delete next.turnedDown
        return next
      })
    ),

  setPlanAnswer: (charId, answer) =>
    set((state) =>
      patchConversation(state, charId, (chat) => ({ ...chat, planAnswer: { ...answer } }))
    ),

  clearPlanAnswer: (charId) =>
    set((state) =>
      patchConversation(state, charId, (chat) => {
        if (!chat.planAnswer) return null
        const next: Conversation = { ...chat }
        delete next.planAnswer
        return next
      })
    ),

  setAdvice: (charId, advice) =>
    set((state) =>
      patchConversation(state, charId, (chat) => {
        if (!advice && !chat.advice) return null
        const next: Conversation = { ...chat }
        if (advice) next.advice = { ...advice }
        else delete next.advice
        return next
      })
    ),

  clearAdvice: () =>
    set((state) => {
      const held = Object.entries(state.bunnyboard.conversations).filter(([, chat]) => chat.advice)
      if (held.length === 0) return {}
      const conversations = { ...state.bunnyboard.conversations }
      for (const [charId, chat] of held) {
        const next: Conversation = { ...chat }
        delete next.advice
        conversations[charId] = next
      }
      return { bunnyboard: { ...state.bunnyboard, conversations } }
    }),

  markRequestSent: (charId) =>
    set((state) => {
      if (state.bunnyboard.requestsSent.includes(charId)) return {}
      return {
        bunnyboard: {
          ...state.bunnyboard,
          requestsSent: [...state.bunnyboard.requestsSent, charId]
        }
      }
    }),

  receiveRequest: (charId) =>
    set((state) => {
      if (state.bunnyboard.requestsReceived.includes(charId)) return {}
      return {
        bunnyboard: {
          ...state.bunnyboard,
          requestsReceived: [...state.bunnyboard.requestsReceived, charId],
          contactsBadge: state.bunnyboard.contactsBadge + 1
        }
      }
    }),

  resolveRequest: (charId) =>
    set((state) => ({
      bunnyboard: {
        ...state.bunnyboard,
        requestsSent: state.bunnyboard.requestsSent.filter((id) => id !== charId),
        requestsReceived: state.bunnyboard.requestsReceived.filter((id) => id !== charId)
      }
    })),

  clearContactsBadge: () =>
    set((state) => {
      if (state.bunnyboard.contactsBadge === 0) return {}
      return { bunnyboard: { ...state.bunnyboard, contactsBadge: 0 } }
    }),

  setSuggestions: (charIds) =>
    set((state) => ({ bunnyboard: { ...state.bunnyboard, suggestions: [...charIds] } })),

  appendFeedPost: (charId, post) =>
    set((state) =>
      patchCharInfo(state, charId, (info = blankCharInfo()) => ({
        ...info,
        feed: [...(info.feed ?? []), post]
      }))
    ),

  toggleFeedLike: (charId, postId) =>
    set((state) =>
      patchCharInfo(state, charId, (info) => {
        if (!info?.feed?.some((post) => post.id === postId)) return null
        return {
          ...info,
          feed: info.feed.map((post) => {
            if (post.id !== postId) return post
            if (post.liked) {
              // Absent means "he has not" for both fields.
              const { liked: _liked, likedOn: _likedOn, ...rest } = post
              return rest
            }
            return { ...post, liked: true, likedOn: state.date }
          })
        }
      })
    ),

  toggleRandomPostLike: () =>
    set((state) => {
      const extras = state.feedExtras
      if (!extras?.randomPost) return {}
      return {
        feedExtras: {
          ...extras,
          randomPost: { ...extras.randomPost, liked: !extras.randomPost.liked }
        }
      }
    }),

  setFeedExtras: (extras) => set({ feedExtras: extras }),

  setGaveContactInfo: (charId) =>
    set((state) =>
      patchCharInfo(state, charId, (info = blankCharInfo()) => {
        const flags = info.flags ?? emptyFlags()
        return flags.gaveContactInfo ? null : { ...info, flags: { ...flags, gaveContactInfo: true } }
      })
    ),

  setNameKnown: (charId) =>
    set((state) =>
      patchCharInfo(state, charId, (info = blankCharInfo()) =>
        info.nameKnown ? null : { ...info, nameKnown: true }
      )
    ),

  setBlocked: (charId, value) =>
    set((state) =>
      patchCharInfo(state, charId, (info = blankCharInfo()) => {
        const flags = info.flags ?? emptyFlags()
        return flags.blocked === value ? null : { ...info, flags: { ...flags, blocked: value } }
      })
    ),

  setIgnoredInvitation: (charId, value) =>
    set((state) =>
      patchCharInfo(state, charId, (info) =>
        !info || (info.ignoredInvitation ?? false) === value
          ? null
          : { ...info, ignoredInvitation: value }
      )
    ),

  clearNewJobNotice: (charId) =>
    set((state) =>
      patchCharInfo(state, charId, (info) => {
        if (!info?.job?.newJobNotice) return null
        // The same test the injection makes (`newJobLine`): a scene before her start day
        // never carried the news.
        if ((info.job.startsOn ?? 0) > state.date) return null
        const { newJobNotice: _spent, ...job } = info.job
        return { ...info, job }
      })
    ),

  addEvents: (events) =>
    set((state) => (events.length === 0 ? {} : { events: [...state.events, ...events] })),

  markEventsSeen: () =>
    set((state) => {
      // Same-object return when there is nothing new, so the save is not dirtied.
      if (state.events.every((event) => event.seen)) return {}
      return { events: state.events.map((event) => (event.seen ? event : { ...event, seen: true })) }
    }),

  markEventNoShow: (eventId, charIds) =>
    set((state) => {
      const index = state.events.findIndex((event) => event.id === eventId)
      if (index < 0) return {}
      const events = [...state.events]
      events[index] = { ...events[index], noShow: [...charIds] }
      return { events }
    }),

  rescheduleEvent: (eventId, date, time) =>
    set((state) => {
      const index = state.events.findIndex((event) => event.id === eventId)
      if (index < 0) return {}
      const event = state.events[index]
      // Same-object return on a move that moves nothing. A plan already stood up is history and
      // does not move.
      if (event.noShow || (event.date === date && event.time === time)) return {}
      const events = [...state.events]
      // `madeOn` and `seen` are kept: the player picked the new slot himself.
      events[index] = { ...event, date, time }
      return { events }
    }),

  takeJob: (jobId, shifts, settledThrough) =>
    set((state) => ({
      job: {
        ...newJobState(jobId, [...shifts], settledThrough),
        raises: state.formerJobs[jobId]?.raises ?? 0
      }
    })),

  recordShiftWorked: (slotId, pay) => {
    const { job, tallies } = get()
    if (!job) return false
    // A slot is credited once however often the boundary is replayed, and the same guard is what
    // makes the lifetime tallies below credit it once too.
    if (job.workedSlots.includes(slotId)) return false

    const streak = job.streak + 1
    // A raise every `RAISE_EVERY` clean shifts, up to the ceiling. `streak` counts since the last
    // raise *or* strike.
    const raised = streak % RAISE_EVERY === 0 && job.raises < MAX_RAISES
    set({
      job: {
        ...job,
        shiftsWorked: job.shiftsWorked + 1,
        earned: job.earned + pay,
        streak,
        raises: raised ? job.raises + 1 : job.raises,
        workedSlots: [...job.workedSlots, slotId]
      },
      tallies: {
        ...tallies,
        moneyEarned: tallies.moneyEarned + pay,
        shiftsWorked: tallies.shiftsWorked + 1
      }
    })
    return raised
  },

  recordStrike: (slotId) =>
    set((state) => {
      if (!state.job) return {}
      return {
        job: {
          ...state.job,
          strikes: state.job.strikes + 1,
          streak: 0,
          settledThrough: Math.max(state.job.settledThrough, slotId)
        }
      }
    }),

  updateJob: (patch) =>
    set((state) => (state.job ? { job: { ...state.job, ...patch } } : {})),

  endJob: (left) =>
    set((state) => {
      if (!state.job) return {}
      const { jobId, raises } = state.job
      return {
        job: null,
        formerJobs: { ...state.formerJobs, [jobId]: { raises, left } },
        jobsClosed: state.jobsClosed.includes(jobId)
          ? state.jobsClosed
          : [...state.jobsClosed, jobId]
      }
    }),

  recordClassMeeting: (code, meeting) =>
    set((state) => {
      const record = state.classRecords[code] ?? { meetings: [] }
      // The date is the identity of the meeting; a replayed boundary is inert.
      if (record.meetings.some((entry) => entry.date === meeting.date)) return {}
      return {
        classRecords: {
          ...state.classRecords,
          [code]: {
            ...record,
            meetings: [...record.meetings, { ...meeting }].sort((a, b) => a.date - b.date)
          }
        }
      }
    }),

  recordExam: (code, exam, examRecord) =>
    set((state) => {
      const record = state.classRecords[code] ?? { meetings: [] }
      if (record[exam]) return {}
      return {
        classRecords: { ...state.classRecords, [code]: { ...record, [exam]: { ...examRecord } } }
      }
    }),

  recordProjectWork: (code, exam, date, time, summary) =>
    set((state) => {
      const record = state.classRecords[code] ?? { meetings: [] }
      const key = exam === 'midterm' ? 'midtermProject' : 'finalProject'
      const project = record[key] ?? { sessions: [] }
      if (project.sessions.some((session) => session.date === date && session.time === time))
        return {}
      const session = { date, time, ...(summary ? { summary } : {}) }
      return {
        classRecords: {
          ...state.classRecords,
          [code]: {
            ...record,
            [key]: {
              sessions: [...project.sessions, session].sort(
                (a, b) => a.date - b.date || a.time - b.time
              )
            }
          }
        }
      }
    }),

  setClassScore: (code, exam, score, heartTier) =>
    set((state) => {
      const record = state.classRecords[code] ?? { meetings: [] }
      const key = exam === 'midterm' ? 'midtermScore' : 'finalScore'
      if (typeof record[key] === 'number') return {}
      const tierKey = exam === 'midterm' ? 'midtermHeartTier' : 'finalHeartTier'
      return {
        classRecords: {
          ...state.classRecords,
          [code]: {
            ...record,
            [key]: score,
            ...(heartTier !== undefined ? { [tierKey]: heartTier } : {})
          }
        }
      }
    }),

  setGradesStanding: (standing) => set({ gradesStanding: standing }),

  setExpelled: () => set({ expelled: true }),

  setMidtermStandingDone: () => set({ midtermStandingDone: true }),

  setFinalsScoresShown: () => set({ finalsScoresShown: true }),

  setPlayerSchedule: (schedule) => set({ playerSchedule: { ...schedule } }),

  recordDroppedClasses: (codes) =>
    set((state) => {
      const fresh = codes.filter((code) => !state.droppedClasses[code])
      if (fresh.length === 0) return {}
      const dropped = { ...state.droppedClasses }
      for (const code of fresh) dropped[code] = { announced: false, date: state.date }
      return { droppedClasses: dropped }
    }),

  markDropAnnounced: (code) =>
    set((state) => {
      const record = state.droppedClasses[code]
      if (!record || record.announced) return {}
      return {
        droppedClasses: { ...state.droppedClasses, [code]: { ...record, announced: true } }
      }
    }),

  recordAddedClasses: (codes) =>
    set((state) => {
      const fresh = codes.filter((code) => !state.addedClasses[code])
      if (fresh.length === 0) return {}
      const added = { ...state.addedClasses }
      for (const code of fresh) added[code] = { announced: false, date: state.date }
      return { addedClasses: added }
    }),

  markAddAnnounced: (code) =>
    set((state) => {
      const record = state.addedClasses[code]
      if (!record || record.announced) return {}
      return { addedClasses: { ...state.addedClasses, [code]: { ...record, announced: true } } }
    }),

  advanceVenusThrough: (slot) =>
    set((state) => (slot > state.venusThrough ? { venusThrough: slot } : {})),

  advanceBunnybotThrough: (slot) =>
    set((state) => (slot > state.bunnybotThrough ? { bunnybotThrough: slot } : {})),

  unlockBunnymap: () => set((state) => (state.bunnymapUnlocked ? {} : { bunnymapUnlocked: true })),

  unlockBunnyshop: () =>
    set((state) => (state.bunnyshopUnlocked ? {} : { bunnyshopUnlocked: true })),

  markVenusJobIntroSent: () =>
    set((state) => (state.venusJobIntroSent ? {} : { venusJobIntroSent: true })),

  markBunnybotContactIntroSent: () =>
    set((state) => (state.bunnybotContactIntroSent ? {} : { bunnybotContactIntroSent: true })),

  markBunnybotFirstPostNudgeSent: () =>
    set((state) => (state.bunnybotFirstPostNudgeSent ? {} : { bunnybotFirstPostNudgeSent: true })),

  markBunnybotTwoTimingTipSent: () =>
    set((state) => (state.bunnybotTwoTimingTipSent ? {} : { bunnybotTwoTimingTipSent: true })),

  markBunnybotSeenTipSent: () =>
    set((state) => (state.bunnybotSeenTipSent ? {} : { bunnybotSeenTipSent: true })),

  queueBunnybotDeferred: (handover) =>
    set((state) =>
      state.bunnybotDeferred.includes(handover)
        ? {}
        : { bunnybotDeferred: [...state.bunnybotDeferred, handover] }
    ),

  clearBunnybotDeferred: () =>
    set((state) => (state.bunnybotDeferred.length === 0 ? {} : { bunnybotDeferred: [] })),

  setNpcRelationships: (relationships) => set({ npcRelationships: { ...relationships } }),

  setNpcOverlay: (overlay) => set({ npcOverlay: overlay }),

  recordNpcFriendships: (pairs) =>
    set((state) => ({ npcFriendships: [...state.npcFriendships, ...pairs] })),

  recordNpcCouples: (couples) =>
    set((state) => {
      const logged = new Set(state.npcCouples.map((c) => `${c.a}|${c.b}@${c.date}`))
      const fresh = couples.filter((c) => !logged.has(`${c.a}|${c.b}@${c.date}`))
      const charInfo = withCouplesFormed(state.charInfo, couples, state.characters)
      return {
        ...(fresh.length > 0 ? { npcCouples: [...state.npcCouples, ...fresh] } : {}),
        ...(charInfo !== state.charInfo ? { charInfo } : {})
      }
    }),

  setSlotRumor: (rumor) => set({ slotRumor: rumor }),

  markOccasionDeclined: (occasionId) =>
    set((state) => {
      if (state.occasionsDeclined.includes(occasionId)) return {}
      return { occasionsDeclined: [...state.occasionsDeclined, occasionId] }
    }),

  recordLastSlotCast: () =>
    set((state) => ({
      lastSlotCast: { date: state.date, time: state.time, charIds: [...state.cast] }
    })),

  recordWeekendOutings: (charIds, saturday) =>
    set((state) => {
      if (charIds.length === 0) return {}
      const next = { ...state.weekendOutings }
      for (const charId of charIds) next[charId] = saturday
      return { weekendOutings: next }
    }),

  recordOutingSlots: (charIds, slotId) =>
    set((state) => {
      if (charIds.length === 0) return {}
      const next = { ...state.outingSlots }
      for (const charId of charIds) next[charId] = slotId
      return { outingSlots: next }
    }),

  setSpringBreakAway: (charIds) => set({ springBreakAway: [...charIds] }),

  setHomecomingVisitor: (charId) => set({ homecomingVisitor: charId }),

  addBreakupsOwed: (breakups) =>
    set((state) =>
      breakups.length === 0 ? {} : { breakupsOwed: [...state.breakupsOwed, ...breakups] }
    ),

  clearBreakupsOwed: () =>
    set((state) => (state.breakupsOwed.length === 0 ? {} : { breakupsOwed: [] })),

  markGraduationSeen: () => set({ graduationSeen: true }),

  markEndingArtWanted: () => set({ endingArtWanted: true }),

  recordFarewell: (charId) =>
    set((state) =>
      state.farewellsDone.includes(charId)
        ? {}
        : { farewellsDone: [...state.farewellsDone, charId] }
    ),

  withdrawFromEvents: (charIds, fromDate, toDate) =>
    set((state) => {
      if (charIds.length === 0) return {}
      const leaving = new Set(charIds)
      let touched = false
      const events: CalendarEvent[] = []
      for (const event of state.events) {
        if (event.date < fromDate || event.date >= toDate) {
          events.push(event)
          continue
        }
        const kept = event.charIds.filter((charId) => !leaving.has(charId))
        if (kept.length === event.charIds.length) {
          events.push(event)
          continue
        }
        touched = true
        if (kept.length > 0) events.push({ ...event, charIds: kept })
      }
      // Same-object return when nothing moved, so the save is not dirtied.
      return touched ? { events } : {}
    }),

  setSceneQuiz: (quiz) => set({ sceneQuiz: quiz ? { ...quiz } : null }),

  answerQuiz: (correct) =>
    set((state) =>
      state.sceneQuiz
        ? {
            sceneQuiz: {
              ...state.sceneQuiz,
              index: state.sceneQuiz.index + 1,
              correct: state.sceneQuiz.correct + (correct ? 1 : 0)
            }
          }
        : {}
    ),

  addPendingTransfer: (entry, character) =>
    set((state) => ({
      pendingTransfers: [
        ...state.pendingTransfers.filter((held) => held.charId !== entry.charId),
        entry
      ],
      pendingCharacters: { ...state.pendingCharacters, [entry.charId]: character }
    })),

  dropPendingTransfer: (charId) =>
    set((state) => {
      const dropped = state.pendingTransfers.filter((entry) => entry.charId === charId)
      if (dropped.length === 0) return {}
      const { [charId]: _dropped, ...pendingCharacters } = state.pendingCharacters
      return {
        pendingTransfers: rehomedTransfers(
          state.pendingTransfers.filter((entry) => entry.charId !== charId),
          dropped
        ),
        pendingCharacters
      }
    }),

  setTransferJob: (charId, job) =>
    set((state) => {
      if (job) return { transferJobs: { ...state.transferJobs, [charId]: job } }
      if (!(charId in state.transferJobs)) return {}
      const { [charId]: _gone, ...transferJobs } = state.transferJobs
      return { transferJobs }
    }),

  setEndingAwaitsTransfers: (waiting) => set({ endingAwaitsTransfers: waiting }),

  admitTransfers: () =>
    set((state) => {
      if (state.pendingTransfers.length === 0) return {}
      const chars = [...state.chars]
      const charInfo = { ...state.charInfo }
      const transfers = [...state.transfers]
      const characters = { ...state.characters }
      let classes = state.classes
      // A class a girl who never arrives brought stays with a girl who does and is seated in it.
      const arriving = (entry: PendingTransfer): boolean =>
        state.pendingCharacters[entry.charId] !== undefined && !state.chars.includes(entry.charId)
      const admitted = rehomedTransfers(
        state.pendingTransfers.filter(arriving),
        state.pendingTransfers.filter((entry) => !arriving(entry))
      )
      for (const { charId, profile, state: moving, classes: hers } of admitted) {
        const character = state.pendingCharacters[charId]
        if (!character || chars.includes(charId)) continue
        chars.push(charId)
        charInfo[charId] = { ...blankCharInfo(), ...profile, ...moving }
        const own = hers && Object.keys(hers).length > 0 ? hers : undefined
        transfers.push({ charId, profile, ...(own ? { classes: own } : {}) })
        if (own) classes = { ...classes, ...own }
        characters[charId] = character
      }
      return {
        chars,
        charInfo,
        transfers,
        classes,
        characters,
        charKeyToId: buildCharKeyToId(characters),
        pendingTransfers: [],
        pendingCharacters: {}
      }
    }),

  toGameSave: () => {
    const state = get()
    return {
      schemaVersion: SAVE_SCHEMA_VERSION,
      ...(state.semesterId !== null ? { semester: state.semesterId } : {}),
      stats: state.stats,
      money: state.money,
      bio: state.bio,
      tallies: state.tallies,
      date: state.date,
      time: state.time,
      // The settled half is the record's, or a transfer's own, and is never written twice.
      charInfo: Object.fromEntries(
        Object.entries(state.charInfo).map(([charId, info]) => [charId, charStateOf(info)])
      ),
      ...(state.transfers.length > 0 ? { transfers: state.transfers } : {}),
      ...(state.pendingTransfers.length > 0 ? { pendingTransfers: state.pendingTransfers } : {}),
      playerSchedule: state.playerSchedule,
      history: state.history,
      // Omitted while it names none, as an absent optional is.
      ...(Object.keys(state.replays).length > 0 ? { replays: state.replays } : {}),
      bunnyboard: state.bunnyboard,
      events: state.events,
      job: state.job,
      jobsClosed: state.jobsClosed,
      ...(Object.keys(state.formerJobs).length > 0 ? { formerJobs: state.formerJobs } : {}),
      ...(state.transcript ? { transcript: state.transcript } : {}),
      inventory: state.inventory,
      classRecords: state.classRecords,
      gradesStanding: state.gradesStanding,
      expelled: state.expelled,
      midtermStandingDone: state.midtermStandingDone,
      finalsScoresShown: state.finalsScoresShown,
      venusThrough: state.venusThrough,
      bunnybotThrough: state.bunnybotThrough,
      bunnymapUnlocked: state.bunnymapUnlocked,
      bunnyshopUnlocked: state.bunnyshopUnlocked,
      venusJobIntroSent: state.venusJobIntroSent,
      bunnybotContactIntroSent: state.bunnybotContactIntroSent,
      bunnybotFirstPostNudgeSent: state.bunnybotFirstPostNudgeSent,
      bunnybotTwoTimingTipSent: state.bunnybotTwoTimingTipSent,
      bunnybotSeenTipSent: state.bunnybotSeenTipSent,
      bunnybotDeferred: state.bunnybotDeferred,
      droppedClasses: state.droppedClasses,
      addedClasses: state.addedClasses,
      npcRelationships: state.npcRelationships,
      npcFriendships: state.npcFriendships,
      npcCouples: state.npcCouples,
      occasionsDeclined: state.occasionsDeclined,
      npcOverlay: state.npcOverlay,
      slotRumor: state.slotRumor,
      lastSlotCast: state.lastSlotCast,
      weekendOutings: state.weekendOutings,
      outingSlots: state.outingSlots,
      springBreakAway: state.springBreakAway,
      ...(state.homecomingVisitor ? { homecomingVisitor: state.homecomingVisitor } : {}),
      ...(state.breakupsOwed.length > 0 ? { breakupsOwed: state.breakupsOwed } : {}),
      ...(Object.keys(state.sceneEventsFired).length > 0
        ? { sceneEventsFired: state.sceneEventsFired }
        : {}),
      ...(state.scenesSinceRedraft > 0 ? { scenesSinceRedraft: state.scenesSinceRedraft } : {}),
      ...(state.readerCold ? { readerCold: state.readerCold } : {}),
      ...(state.readerColdsHad.length > 0 ? { readerColdsHad: state.readerColdsHad } : {}),
      feedExtras: state.feedExtras,
      graduationSeen: state.graduationSeen,
      farewellsDone: state.farewellsDone,
      endingArtWanted: state.endingArtWanted,
      scene: get().captureScene()
    }
  }
}))

/** Each charId's gender off its character, the map the passes word her memories in. */
export function gendersOf(
  charIds: readonly string[],
  characters: Readonly<Record<string, Pick<Character, 'gender'>>>
): Record<string, Gender> {
  return Object.fromEntries(charIds.map((charId) => [charId, genderOf(characters[charId])]))
}

/** The stored conversation with `charId`, or a fresh empty one. */
function conversationWith(bunnyboard: BunnyboardState, charId: string): Conversation {
  return (
    bunnyboard.conversations[charId] ?? { charId, messages: [], unread: 0, summary: null }
  )
}

/**
 * The memory written the first time a character meets the reader, worded for the holder's
 * gender; it dates the meeting.
 */
function firstImpression(
  memories: readonly CharMemory[],
  date: number,
  holder: Gender
): CharMemory {
  const bad = memories[0]?.type === 'disliked' || memories[0]?.type === 'hated'
  const { them } = PRONOUNS[holder]
  return bad
    ? { date, type: 'disliked', desc: `the reader made a bad first impression on ${them}` }
    : { date, type: 'liked', desc: `the reader made a good first impression on ${them}` }
}

/**
 * Whether `text` says `firstName` out loud — the one definition of "this names her", shared by
 * the scene scan above and the loop's pre-send guard.
 */
export function namesCharacter(text: string, firstName: string): boolean {
  const name = firstName.trim()
  if (!name) return false
  return namePattern(name).test(text)
}

/** The compiled pattern for one first name, cached for the session. */
const namePatterns = new Map<string, RegExp>()
function namePattern(name: string): RegExp {
  let pattern = namePatterns.get(name)
  if (!pattern) {
    pattern = new RegExp(`\\b${escapeRegExp(name)}\\b`, 'i')
    namePatterns.set(name, pattern)
  }
  return pattern
}
