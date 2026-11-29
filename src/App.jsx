import { useState, useEffect, createContext, useContext } from "react";
import { storage } from "./storage";
import { configureSupabase, isConfigured, signUpWithEmail, signInWithEmail, signOut as supabaseSignOut, onAuthChange, getCurrentUser } from "./supabase";
import { searchTV, getTrendingTV, posterUrl, discoverByGenre, getCredits } from "./tmdb";
import SceneVault from "./SceneVault";
import {
  Star, Tv, Zap, HelpCircle, Newspaper, Flame, RotateCw, Swords,
  Clock, Mic, Smile, Bookmark, BarChart2, ArrowLeft, Plus, Trash2, Check,
  Calendar, Compass, Trophy, Award, BookOpen, Skull, Repeat, Timer, Shield, Crosshair, Puzzle,
  Search, Share2, X, PlusCircle, Download, Wifi, KeyRound, User, Pencil, Palette, NotebookPen, Crown,
} from "lucide-react";

const ACCENTS = { cyan: "#00AEEF", magenta: "#EC008C", yellow: "#FFC700", red: "#E31E24", riddle: "#00A651" };
const INK = "#14140f";
const PAPER = "#FAF9F5";

const THEMES = {
  classic: { label: "Classic", filter: "none", swatch: "#FAF9F5" },
  dark: { label: "Dark", filter: "invert(1) hue-rotate(180deg)", swatch: "#14140f" },
  sepia: { label: "Sunday Comics", filter: "sepia(0.4) saturate(1.15) contrast(1.05) brightness(1.02)", swatch: "#D8C39A" },
  villain: { label: "Villain Mode", filter: "invert(1) hue-rotate(260deg) saturate(1.5) contrast(1.1)", swatch: "#2E1A47" },
};

const AVATAR_EMOJIS = ["🦸", "🦹", "🐱", "🐶", "👾", "🎭", "⚡", "🌀", "🦊", "🐸"];
const AVATAR_COLORS = ["cyan", "magenta", "yellow", "red", "riddle"];

const BurstCtx = createContext(() => {});
const TmdbKeyCtx = createContext({ tmdbKey: "", setTmdbKey: () => {} });
function useTmdbKeyCtx() { return useContext(TmdbKeyCtx); }
function useBurst() { return useContext(BurstCtx); }

function ComicBurst({ burst }) {
  if (!burst) return null;
  const isInk = burst.variant === "ink";
  return (
    <div style={{ position: "fixed", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, pointerEvents: "none" }}>
      {isInk && (
        <div
          key={burst.id + "-ink"}
          className="ink-splash"
          style={{
            position: "absolute", width: "260px", height: "260px", background: burst.color || "#FFC700",
            borderRadius: "60% 40% 55% 45% / 45% 55% 40% 60%",
          }}
        />
      )}
      <div key={burst.id} className="comic-burst-text" style={{ position: "relative", fontFamily: "'Bangers', cursive", fontSize: "56px", color: burst.color || "#FFC700", WebkitTextStroke: "3px #14140f", textShadow: "4px 4px 0 #14140f", textAlign: "center", padding: "0 20px" }}>
        {burst.text}
      </div>
    </div>
  );
}

/* ---------------- FEED DATA ---------------- */

const TABS = [
  { id: "all", label: "All", icon: Tv },
  { id: "news", label: "News", icon: Newspaper },
  { id: "throwback", label: "Throwback", icon: Star },
  { id: "whatif", label: "What If", icon: Zap },
  { id: "didyouknow", label: "Did You Know", icon: HelpCircle },
  { id: "superheroes", label: "Marvel & DC", icon: Shield },
  { id: "trending", label: "🔴 Live Trending", icon: Wifi },
];

const ITEMS = [
  { id: 1, category: "news", accent: "cyan", show: "Amphibia", era: "Modern", title: "New spin-off short teased at animation showcase", blurb: "A brief teaser hints at a follow-up project set after the main series' ending.", detail: "Studios have leaned into shorts and specials as a lower-risk way to keep a world alive between full seasons." },
  { id: 2, category: "throwback", accent: "yellow", show: "Tom and Jerry", era: "Classic", title: "Premiered in 1940, still chasing 80+ years later", blurb: "One of the longest-running cat-and-mouse rivalries in animation history.", detail: "The original theatrical shorts won multiple Academy Awards for Best Animated Short Film." },
  { id: 3, category: "whatif", accent: "magenta", show: "Avatar: The Last Airbender", era: "Modern", title: "What if Zuko never got banished?", blurb: "A world where the crown prince stays home changes the entire shape of the war.", detail: "Fan theories usually argue this version removes the character's core redemption arc entirely." },
  { id: 4, category: "didyouknow", accent: "cyan", show: "Looney Tunes", era: "Classic", title: "Bugs Bunny's carrot-crunch was a comedic timing trick", blurb: "The pause before the punchline is borrowed straight from vaudeville stage timing.", detail: "Animators studied live comedians to nail the beat between setup and gag." },
  { id: 5, category: "news", accent: "red", show: "The Owl House", era: "Modern", title: "Fan campaign pushes for a continuation special", blurb: "Online communities continue rallying years after the finale aired.", detail: "Grassroots renewal campaigns have become a recurring pattern for beloved-but-cancelled shows." },
  { id: 6, category: "throwback", accent: "magenta", show: "DuckTales", era: "Classic", title: "The 1987 original kicked off a Disney afternoon era", blurb: "Scrooge McDuck's money-bin dives inspired a whole generation of adventure cartoons.", detail: "Its success helped convince Disney to invest heavily in original TV animation through the 90s." },
  { id: 7, category: "whatif", accent: "yellow", show: "Gravity Falls", era: "Modern", title: "What if Dipper stayed in Gravity Falls year-round?", blurb: "No summer-only visits — just a kid growing up inside the mystery full time.", detail: "It would turn a mystery-of-the-week structure into something closer to a slow-burn small-town drama." },
  { id: 8, category: "didyouknow", accent: "red", show: "SpongeBob SquarePants", era: "Modern", title: "Created by a marine biologist", blurb: "The show's creator taught marine biology before moving into animation.", detail: "That background shows up in the ocean-accurate (if goofy) sea creature designs." },
  { id: 9, category: "news", accent: "yellow", show: "Rick and Morty", era: "Modern", title: "Writers tease a darker turn for the next arc", blurb: "Early interviews suggest the show is leaning back into its sci-fi horror roots.", detail: "The show has swung between slapstick and existential dread since its first season." },
  { id: 10, category: "throwback", accent: "cyan", show: "Scooby-Doo, Where Are You!", era: "Classic", title: "The 'unmask the villain' format started here in 1969", blurb: "The mystery-of-the-week formula became a genre template for decades.", detail: "Nearly every masked-villain cartoon since owes some structural debt to this show." },
  { id: 11, category: "whatif", accent: "cyan", show: "Steven Universe", era: "Modern", title: "What if Pink Diamond never shattered her old identity?", blurb: "A version of the story where the rebellion never has to hide behind a new name.", detail: "This reshuffles nearly every mystery-box reveal from the show's first three seasons." },
  { id: 12, category: "didyouknow", accent: "yellow", show: "Adventure Time", era: "Modern", title: "Finn was originally going to be much older", blurb: "Early pitches sketched out an adult protagonist before the show landed on a kid hero.", detail: "The tonal whiplash between childlike humor and heavy themes became the show's signature." },
  { id: 15, category: "news", accent: "magenta", show: "Teen Titans", era: "Modern", title: "Original voice cast reunites for anniversary panel", blurb: "A convention panel brought together most of the original main cast.", detail: "Anniversary reunions have become a reliable way for older shows to resurface in the news cycle." },
  { id: 16, category: "throwback", accent: "red", show: "He-Man and the Masters of the Universe", era: "Classic", title: "Born from a toy line, not the other way around", blurb: "The show was built to support an existing action-figure line from Mattel.", detail: "This toys-first model became a common (if controversial) 80s cartoon business strategy." },

  { id: 20, category: "throwback", accent: "yellow", show: "Animaniacs", era: "Classic", title: "Turned variety-show chaos into a Saturday morning institution", blurb: "The Warner siblings bounced between parody sketches like a cartoon sketch-comedy show.", detail: "Its rapid-fire pop-culture references were written to land with parents as much as kids." },
  { id: 21, category: "throwback", accent: "magenta", show: "The Powerpuff Girls", era: "Classic", title: "Three kindergarteners built from sugar, spice, and a lab accident", blurb: "Blossom, Bubbles, and Buttercup saved Townsville on a near-daily basis.", detail: "The show's stripped-down, geometric art style became instantly iconic and widely imitated." },
  { id: 22, category: "throwback", accent: "cyan", show: "Dexter's Laboratory", era: "Classic", title: "A boy genius's secret lab kept getting wrecked by his own sister", blurb: "Dee Dee's 'ooh, whatcha doing?' became a running franchise-wide gag.", detail: "The show helped launch what fans now call the first wave of the Cartoon Cartoons era." },
  { id: 23, category: "throwback", accent: "red", show: "Courage the Cowardly Dog", era: "Classic", title: "A pink dog protected two elderly farmers from a new nightmare weekly", blurb: "Its horror-tinged visuals were unusually intense for a kids' show.", detail: "Muriel and Eustace's isolated farmhouse became one of animation's most quietly unsettling settings." },
  { id: 24, category: "throwback", accent: "yellow", show: "Ed, Edd n Eddy", era: "Classic", title: "Three friends chased jawbreaker money in a cul-de-sac with no adults", blurb: "The show never once showed a parent on screen for its entire run.", detail: "That total absence of adults became part of the show's surreal, kid-logic charm." },
  { id: 25, category: "throwback", accent: "magenta", show: "Invader Zim", era: "Classic", title: "An impatient alien invader kept getting outsmarted by his own robot", blurb: "GIR's chaos usually did more damage to the mission than any human ever could.", detail: "Its cancellation-then-cult-revival arc is one of the more dramatic fan-campaign stories in TV animation." },
  { id: 26, category: "throwback", accent: "cyan", show: "Kim Possible", era: "Classic", title: "A high schooler balanced cheer practice with globe-trotting spy work", blurb: "Ron Stoppable and Rufus turned sidekick comic relief into a genuine fan-favorite duo.", detail: "The villain-of-the-week format let the show build an unusually deep rogues' gallery over time." },
  { id: 27, category: "throwback", accent: "red", show: "Phineas and Ferb", era: "Classic", title: "Two step-brothers built something impossible before summer ended, daily", blurb: "Candace's attempts to bust them never once actually worked.", detail: "The show's musical numbers were dense enough that composers treated it almost like a variety show." },
  { id: 28, category: "news", accent: "cyan", show: "Regular Show", era: "Modern", title: "Former crew reportedly floating reunion-short ideas", blurb: "Nothing official yet, but alumni interviews keep hinting at it.", detail: "Cult favorites with strong online fandoms are increasingly likely to get revival attempts." },
  { id: 29, category: "news", accent: "yellow", show: "We Bare Bears", era: "Modern", title: "Spin-off content keeps expanding the bears' extended universe", blurb: "Grizzly, Panda, and Ice Bear's world has grown well past the original show's scope.", detail: "The franchise's low-stakes, slice-of-life tone has aged into one of its biggest strengths." },
  { id: 30, category: "news", accent: "magenta", show: "Miraculous Ladybug", era: "Modern", title: "The show's central identity mystery keeps edging toward resolution", blurb: "Marinette and Adrien's secret identities remain the show's longest-running hook.", detail: "The series has become a genuinely global hit well beyond its French origins." },
  { id: 31, category: "didyouknow", accent: "cyan", show: "Infinity Train", era: "Modern", title: "Nearly every season swapped out its entire main cast", blurb: "That structure is almost unheard of for a kids' animated series.", detail: "It let the show tell fully self-contained emotional arcs season to season instead of one long serialized plot." },
  { id: 32, category: "news", accent: "red", show: "Craig of the Creek", era: "Modern", title: "The 'creek-verse' keeps expanding with new neighborhood side stories", blurb: "Side characters keep getting spotlight episodes of their own.", detail: "Its treatment of childhood imagination as genuinely epic has drawn frequent comparisons to old-school adventure cartoons." },
  { id: 33, category: "whatif", accent: "yellow", show: "Invader Zim", era: "Classic", title: "What if Zim's mission had actually succeeded?", blurb: "An Earth under tiny, paranoid alien rule looks stranger than you'd expect.", detail: "GIR alone would probably still find a way to make the takeover collapse from the inside." },
  { id: 34, category: "whatif", accent: "magenta", show: "Courage the Cowardly Dog", era: "Classic", title: "What if Courage stopped being afraid of anything?", blurb: "Half the show's tension comes from his fear working against his own instincts.", detail: "Removing that fear might turn him into the horror the farmhouse usually fights off." },

  { id: 40, category: "superheroes", accent: "cyan", show: "Batman: The Animated Series", era: "DC · Classic", title: "Redefined how dark and stylish a kids' cartoon could look", blurb: "Its art-deco 'dark deco' style still shapes how Batman looks on screen today.", detail: "It premiered September 5, 1992, and remains one of the most acclaimed superhero cartoons ever made." },
  { id: 41, category: "superheroes", accent: "magenta", show: "X-Men: The Animated Series", era: "Marvel · Classic", title: "Adapted comic-book soap opera plots almost beat for beat", blurb: "It taught a whole generation who Gambit, Jubilee, and Bishop were.", detail: "It premiered October 31, 1992 — just seven weeks after Batman: The Animated Series." },
  { id: 42, category: "superheroes", accent: "yellow", show: "Spider-Man: The Animated Series", era: "Marvel · Classic", title: "Wove multiple classic villains into one long-running arc", blurb: "It skipped the villain-of-the-week format for something closer to a serialized story.", detail: "It leaned heavily into Spider-Man's classic rogues' gallery across seasons rather than one-off threats." },
  { id: 43, category: "superheroes", accent: "red", show: "Justice League Unlimited", era: "DC · Classic", title: "Expanded the roster to dozens of DC heroes in rotation", blurb: "The show treated its ensemble cast almost like a rotating team book.", detail: "It built directly on the tone and continuity established by Batman: The Animated Series." },
  { id: 44, category: "superheroes", accent: "cyan", show: "Young Justice", era: "DC · Modern", title: "Followed teen sidekicks running a covert team of their own", blurb: "It let younger heroes operate outside their mentors' shadows.", detail: "Its serialized, multi-season plotting was unusually ambitious for a Saturday morning slot." },
  { id: 45, category: "superheroes", accent: "magenta", show: "Harley Quinn", era: "DC · Modern", title: "The adult-animated take leans hard into Harley and Ivy's bond", blurb: "Their relationship has become the emotional core of the whole series.", detail: "It's one of the more character-driven takes on Gotham's rogues' gallery to date." },
  { id: 46, category: "superheroes", accent: "yellow", show: "X-Men '97", era: "Marvel · Modern", title: "Season 2 just landed, continuing the direct sequel to the 1992 original", blurb: "It picks up the '90s series' story instead of rebooting it from scratch.", detail: "Season 1 premiered March 20, 2024; season 2 premiered July 1, 2026." },
  { id: 47, category: "superheroes", accent: "red", show: "What If...?", era: "Marvel · Modern", title: "Marvel's own anthology asks exactly the kind of question this app is built around", blurb: "Each episode flips one MCU moment and follows the fallout.", detail: "It premiered August 11, 2021, as Marvel Studios' first animated series." },
  { id: 48, category: "superheroes", accent: "cyan", show: "X-Men: The Animated Series", era: "Marvel · Classic", title: "Launched the same year as Batman: The Animated Series", blurb: "Two of the most influential superhero cartoons ever made debuted seven weeks apart in 1992.", detail: "Together they helped kick off what's often called the modern era of superhero animation." },

  { id: 100, category: "throwback", accent: "yellow", show: "Dexter's Laboratory", era: "Classic", title: "A boy-genius's secret lab never once stayed secret from his sister", blurb: "Dexter's hidden lab and his sister Dee Dee's uncanny ability to find it anyway drove most of the plots.", detail: "It was one of Cartoon Network's original 'Cartoon Cartoons' launched in the mid-90s." },
  { id: 101, category: "throwback", accent: "magenta", show: "The Powerpuff Girls", era: "Classic", title: "Sugar, spice, and everything nice — plus an accidental dose of Chemical X", blurb: "Three kindergarten-age superheroes were created by lab accident and immediately put to work saving their city.", detail: "The show later got a 2016 reboot and inspired an ongoing live-action pilot conversation for years." },
  { id: 102, category: "throwback", accent: "cyan", show: "Ed, Edd n Eddy", era: "Classic", title: "Three kids, one endless scheme to buy jawbreakers", blurb: "The trio's cul-de-sac cons almost never worked out the way they planned.", detail: "It ran for over a decade, becoming one of Cartoon Network's longest-running original series." },
  { id: 103, category: "throwback", accent: "red", show: "Courage the Cowardly Dog", era: "Classic", title: "A dog who's scared of everything still keeps showing up to save the day", blurb: "Courage's farmhouse in Nowhere kept attracting genuinely unsettling threats for a kids' show.", detail: "It's remembered as one of the more atmospheric, horror-tinged cartoons of its era." },
  { id: 104, category: "throwback", accent: "yellow", show: "Johnny Bravo", era: "Classic", title: "All charm, zero results, every single episode", blurb: "Johnny's pickup lines famously never worked, which was kind of the whole joke.", detail: "The show leaned heavily on classic Hollywood parody and guest-star cameos." },
  { id: 105, category: "throwback", accent: "magenta", show: "Cow and Chicken", era: "Classic", title: "A cow and a chicken, raised as siblings, no explanation given", blurb: "The show never once addressed why two farm animals had human parents.", detail: "Its recurring villain, the Red Guy, became one of the more oddly memorable Cartoon Network baddies." },
  { id: 106, category: "throwback", accent: "cyan", show: "The Grim Adventures of Billy & Mandy", era: "Classic", title: "Death himself lost a limbo contest and got stuck as a kid's best friend", blurb: "Grim's servitude to Billy and Mandy came from a bet he never should have made.", detail: "It later got its own crossover special pitting the trio against other Cartoon Network characters." },
  { id: 107, category: "throwback", accent: "red", show: "Foster's Home for Imaginary Friends", era: "Classic", title: "A boarding house for imaginary friends nobody imagines anymore", blurb: "Bloo and his friends live in a home built specifically to house abandoned imaginary companions.", detail: "The premise let the show explore some surprisingly bittersweet ideas about growing up." },
  { id: 108, category: "throwback", accent: "yellow", show: "Codename: Kids Next Door", era: "Classic", title: "A whole secret organization run entirely by ten-year-olds", blurb: "The KND fought adult tyranny with treehouse tech and a numbered operative system.", detail: "Every character and vehicle name doubled as a spelled-out acronym, a running gag through the whole series." },
  { id: 109, category: "throwback", accent: "magenta", show: "Samurai Jack", era: "Classic", title: "A time-displaced samurai just wants to go home and stop the demon Aku", blurb: "The show's sparse dialogue and painterly backgrounds set it apart from anything else airing at the time.", detail: "It returned in 2017 for a fifth season aimed at an older audience, finally ending Jack's story." },
  { id: 110, category: "throwback", accent: "cyan", show: "Rugrats", era: "Classic", title: "Babies narrate their own adventures, adults never quite catch on", blurb: "Tommy, Chuckie, and the twins saw their ordinary house as a world of grand quests.", detail: "It was one of the original three shows that launched Nicktoons back in 1991." },
  { id: 111, category: "throwback", accent: "red", show: "Doug", era: "Classic", title: "A middle schooler's diary narrates his most ordinary anxieties", blurb: "Doug Funnie's daydreams and small worries made him one of animation's most relatable kids.", detail: "It began on Nickelodeon before Disney acquired and continued the show in the late 90s." },
  { id: 112, category: "throwback", accent: "yellow", show: "The Ren & Stimpy Show", era: "Classic", title: "A chihuahua and a cat pushed cartoon gross-out humor to new places", blurb: "Its rubbery character designs and extreme close-ups became instantly recognizable.", detail: "It's often credited with paving the way for the more adult-leaning animation that followed it." },
  { id: 113, category: "throwback", accent: "magenta", show: "Hey Arnold!", era: "Classic", title: "A football-headed kid navigates city life from a boarding house", blurb: "Arnold's neighborhood full of oddball characters made his city feel like its own character.", detail: "Its unusually grounded, working-class setting stood out from most kids' cartoons of the era." },
  { id: 114, category: "throwback", accent: "cyan", show: "Rocko's Modern Life", era: "Classic", title: "An anxious wallaby just wants to survive suburban life", blurb: "Rocko's mundane errands kept spiraling into absurd corporate and bureaucratic nightmares.", detail: "It's now recognized for sneaking in surprisingly sharp social satire for a 90s cartoon." },
  { id: 115, category: "throwback", accent: "red", show: "CatDog", era: "Classic", title: "Conjoined siblings, one cat half and one dog half, forever disagreeing", blurb: "The two halves of one body rarely wanted the same thing at the same time.", detail: "The premise made nearly every episode a built-in conflict between order and chaos." },
  { id: 116, category: "throwback", accent: "yellow", show: "TaleSpin", era: "Disney · Classic", title: "Baloo trades the jungle for a cargo plane and a whole new cast", blurb: "The Jungle Book bear became a bush pilot in this Disney Afternoon adventure spin-off.", detail: "It was part of the same Disney Afternoon block that helped launch DuckTales." },
  { id: 117, category: "throwback", accent: "magenta", show: "Darkwing Duck", era: "Disney · Classic", title: "A self-styled superhero fights crime mostly for the applause", blurb: "Darkwing's ego was as big a part of the show as his gadgets and villains.", detail: "The character got a modern comic book revival years after the show ended." },
  { id: 118, category: "throwback", accent: "cyan", show: "Recess", era: "Disney · Classic", title: "The playground has its own politics, and Fourth Grade runs it", blurb: "A tight-knit friend group navigated recess-yard hierarchy like its own tiny society.", detail: "It was praised for grounding its humor in genuinely kid-level stakes and friendships." },

  { id: 130, category: "news", accent: "cyan", show: "The Amazing World of Gumball", era: "Modern", title: "A blue cat and his goldfish brother anchor one of the most visually chaotic sitcoms in animation", blurb: "The show mixes 2D characters, live-action backgrounds, and CGI props in the same frame.", detail: "That mixed-media style became one of its most distinctive creative choices." },
  { id: 131, category: "news", accent: "magenta", show: "Regular Show", era: "Modern", title: "Two slacker groundskeepers keep turning chores into cosmic-scale disasters", blurb: "Mordecai and Rigby's laziness is usually what kicks off the episode's escalating chaos.", detail: "Its surreal streak made it a favorite for viewers who grew up with the network's earlier shows." },
  { id: 132, category: "news", accent: "yellow", show: "We Bare Bears", era: "Modern", title: "Three bear brothers just want to fit in with humans", blurb: "Grizzly, Panda, and Ice Bear's attempts to make human friends rarely go smoothly.", detail: "Ice Bear's near-total silence became one of the show's most quoted running jokes." },
  { id: 133, category: "news", accent: "red", show: "Craig of the Creek", era: "Modern", title: "A creek behind the neighborhood becomes an entire kid-run universe", blurb: "Craig and his friends treat the local creek like an open-world adventure map.", detail: "The show is known for genuinely diverse, low-stakes storytelling about childhood imagination." },
  { id: 134, category: "news", accent: "cyan", show: "OK K.O.! Let's Be Heroes", era: "Modern", title: "A kid hero trains at a strip-mall martial arts dojo next to a bodega", blurb: "K.O.'s hero journey plays out at ground level, among everyday shopkeepers and neighborhood villains.", detail: "It doubled as a loving homage to decades of action-cartoon and video game tropes." },
  { id: 135, category: "news", accent: "magenta", show: "Infinity Train", era: "Modern", title: "A mysterious train's cars each contain their own self-contained world", blurb: "Every season follows new riders working through personal issues one train car at a time.", detail: "Its anthology structure let each season stand almost entirely on its own." },
  { id: 136, category: "news", accent: "yellow", show: "Phineas and Ferb", era: "Disney · Modern", title: "Two stepbrothers try to cram their entire summer bucket list into one day, repeatedly", blurb: "Meanwhile their sister keeps trying, and failing, to get them caught.", detail: "A secret-agent platypus subplot runs in parallel to the brothers' schemes nearly every episode." },
  { id: 137, category: "news", accent: "red", show: "Star vs. the Forces of Evil", era: "Disney · Modern", title: "An interdimensional princess brings chaos magic to an ordinary high school", blurb: "Star's wand causes as many problems as it solves for her host family on Earth.", detail: "The show gradually shifted from monster-of-the-week comedy into a much larger serialized story." },
  { id: 138, category: "news", accent: "cyan", show: "Kim Possible", era: "Disney · Modern", title: "A teenager saves the world after school, then still has homework", blurb: "Kim's double life as a crime-fighter never excused her from ordinary teenage responsibilities.", detail: "Her tech-genius sidekick Wade coordinated missions entirely from his bedroom computer." },
  { id: 139, category: "news", accent: "magenta", show: "American Dragon: Jake Long", era: "Disney · Modern", title: "A New York teenager moonlights as the city's dragon protector", blurb: "Jake balances homework, skateboarding, and guarding a hidden magical community.", detail: "It was one of Disney's earlier attempts at an urban-fantasy action-comedy hybrid." },
  { id: 140, category: "news", accent: "yellow", show: "The Fairly OddParents", era: "Modern", title: "Two fairy godparents grant a kid's wishes, which never go quite as planned", blurb: "Timmy's wishes reliably backfire in ways that teach the exact lesson he was trying to avoid.", detail: "The show's wish-based structure made it one of Nickelodeon's most flexible comedy engines." },
  { id: 141, category: "news", accent: "red", show: "Danny Phantom", era: "Modern", title: "A lab accident turns an ordinary teen half-ghost", blurb: "Danny has to hide his ghost half from classmates while fighting escaped spirits from the Ghost Zone.", detail: "It blended teen-drama beats with a genuinely large ghost-villain roster." },

  { id: 150, category: "superheroes", accent: "cyan", show: "The Avengers: Earth's Mightiest Heroes", era: "Marvel · Modern", title: "Assembled the classic Avengers roster years before the movies did it", blurb: "The show drew deep from decades of comics continuity to build its version of the team.", detail: "Several of its plotlines and character pairings later echoed in the live-action films." },
  { id: 151, category: "superheroes", accent: "magenta", show: "Ultimate Spider-Man", era: "Marvel · Modern", title: "Peter Parker gets recruited, trained, and constantly second-guessed by S.H.I.E.L.D.", blurb: "The show leaned into fourth-wall-breaking humor alongside its hero-team dynamics.", detail: "It featured a rotating cast of guest heroes pulled from across the wider Marvel roster." },
  { id: 152, category: "superheroes", accent: "yellow", show: "Guardians of the Galaxy", era: "Marvel · Modern", title: "A ragtag crew of misfits protects the galaxy mostly by accident", blurb: "Star-Lord's team bickers its way through cosmic threats with more heart than coordination.", detail: "The animated version predates and runs parallel to the film franchise's own continuity." },
  { id: 153, category: "superheroes", accent: "red", show: "Teen Titans Go!", era: "DC · Modern", title: "The Titans trade drama for pure gag-a-minute comedy", blurb: "It reimagines the same core team from Teen Titans in a much sillier, shorts-based format.", detail: "Its tonal shift from the original Teen Titans became one of the more debated reboots in the fandom." },
  { id: 154, category: "superheroes", accent: "cyan", show: "The Batman", era: "DC · Modern", title: "A younger, earlier-career take on Bruce Wayne's war on crime", blurb: "This version leaned into a stylized, almost anime-influenced visual approach to Gotham.", detail: "It introduced its own reworked versions of several classic Bat-villains." },
  { id: 155, category: "superheroes", accent: "magenta", show: "Green Lantern: The Animated Series", era: "DC · Modern", title: "Hal Jordan patrols deep space with a ring that runs on willpower", blurb: "The show pushed further into cosmic, sci-fi Green Lantern lore than most adaptations attempt.", detail: "Its CG-animated art style set it apart visually from most DC animated shows of its era." },
  { id: 156, category: "superheroes", accent: "yellow", show: "Superman: The Animated Series", era: "DC · Classic", title: "The same creative team behind Batman: The Animated Series took on Metropolis next", blurb: "It shares a shared animated universe with Batman: The Animated Series and Justice League.", detail: "Its finale directly set up the events that later kicked off Justice League." },
  { id: 157, category: "superheroes", accent: "red", show: "Batman Beyond", era: "DC · Classic", title: "An aging Bruce Wayne trains a new Batman for a future Gotham", blurb: "Terry McGinnis dons a redesigned suit while Bruce coaches him from the shadows.", detail: "It's set decades after the original Batman: The Animated Series, in the same shared continuity." },
  { id: 158, category: "superheroes", accent: "cyan", show: "Static Shock", era: "DC · Classic", title: "A teenager struck by a chemical gas accident becomes an electric-powered hero", blurb: "Virgil Hawkins balances high school life with a growing rogues' gallery of fellow 'Bang Baby' villains.", detail: "It was one of the more prominent Black-led superhero cartoons of its era." },
  { id: 159, category: "superheroes", accent: "magenta", show: "My Adventures with Superman", era: "DC · Modern", title: "A younger, anime-influenced take on Clark, Lois, and Jimmy as a trio finding their footing together", blurb: "The show frames Clark's early superhero years as much a story about friendship as it is about powers.", detail: "Its visual style draws heavily from modern anime staging and character design." },

  { id: 170, category: "didyouknow", accent: "cyan", show: "Rugrats", era: "Classic", title: "The babies' voices were performed almost entirely by adult women", blurb: "Casting adult voice actors for the toddlers helped keep the delivery consistent across the show's long run.", detail: "This is a common practice across animation, since child actors' voices change quickly as they grow." },
  { id: 171, category: "didyouknow", accent: "magenta", show: "Codename: Kids Next Door", era: "Classic", title: "Almost every proper noun in the show was a backronym", blurb: "Vehicles, gadgets, and operative names were all built around spelled-out acronyms.", detail: "Writers reportedly had to work backward from a phrase to invent a fitting acronym for it." },
  { id: 172, category: "didyouknow", accent: "yellow", show: "Kim Possible", era: "Modern", title: "The show's slang and tech gadgets were designed to feel a step ahead of real early-2000s tech", blurb: "Wade's inventions leaned into gadget fantasy that felt just out of reach for viewers at the time.", detail: "Its late-2000s finale gave the series one of the more definitive series-ending stories in Disney Channel animation." },
  { id: 173, category: "didyouknow", accent: "red", show: "Hey Arnold!", era: "Classic", title: "The show's city setting was deliberately never named", blurb: "Creators wanted the city to feel like a composite of real urban neighborhoods rather than one specific place.", detail: "Its detailed background art was inspired by research trips through several real American cities." },
  { id: 174, category: "didyouknow", accent: "cyan", show: "Samurai Jack", era: "Classic", title: "Later seasons dropped most of the show's dialogue almost entirely", blurb: "Some episodes relied on visuals and sound design alone to carry entire sequences.", detail: "That minimalist approach became one of the show's most studied stylistic choices in animation circles." },

  { id: 190, category: "whatif", accent: "magenta", show: "Invader Zim", era: "Classic", title: "What if Zim's invasion had actually succeeded?", blurb: "A version of the show where Earth's fate hinges on Zim being competent instead of chaotic.", detail: "It would trade the show's slapstick failure loop for something much closer to genuine sci-fi stakes." },
  { id: 191, category: "whatif", accent: "yellow", show: "Danny Phantom", era: "Modern", title: "What if Danny's ghost half had taken over completely?", blurb: "A darker branch point exploring the show's own 'evil future Danny' concept as the main timeline.", detail: "The show already flirted with this idea directly in one of its own alternate-future episodes." },
  { id: 192, category: "whatif", accent: "cyan", show: "Dexter's Laboratory", era: "Classic", title: "What if Dexter and Mandark actually became lab partners?", blurb: "Two rival boy geniuses combining forces instead of sabotaging each other every episode.", detail: "Their rivalry was so central to the show's format that a truce would reshape almost every plot." },
  { id: 193, category: "whatif", accent: "red", show: "Batman Beyond", era: "DC · Classic", title: "What if Terry McGinnis had met a younger Bruce Wayne instead of an aging one?", blurb: "A version of the mentorship built on shared youth and reflexes instead of hard-won experience.", detail: "It would flip the show's core generational-torch-passing theme on its head entirely." },
];

const CATEGORY_LABEL = { news: "News", throwback: "Throwback", whatif: "What If", didyouknow: "Did You Know", superheroes: "Marvel & DC" };

/* ---------------- PLAYGROUND DATA: SET 1 ---------------- */

const TRIVIA = [
  { q: "Which cartoon popularized the 'unmask the villain' mystery format in 1969?", options: ["Scooby-Doo, Where Are You!", "DuckTales", "Tom and Jerry", "He-Man"], answer: 0 },
  { q: "SpongeBob SquarePants' creator originally taught which subject?", options: ["Chemistry", "Marine biology", "Art history", "Physics"], answer: 1 },
  { q: "Which studio's shorts, starting in 1930, became known as Looney Tunes?", options: ["Disney", "Warner Bros.", "MGM", "Hanna-Barbera"], answer: 1 },
  { q: "DuckTales (1987) centers on which wealthy duck?", options: ["Donald Duck", "Launchpad McQuack", "Scrooge McDuck", "Gladstone Gander"], answer: 2 },
  { q: "He-Man and the Masters of the Universe was created mainly to support what?", options: ["A comic book", "A toy line", "A movie", "A theme park"], answer: 1 },
  { q: "Which show follows a family of amphibians navigating a rebellion, told through a girl trapped in their world?", options: ["Amphibia", "Gravity Falls", "The Owl House", "Steven Universe"], answer: 0 },
  { q: "Batman: The Animated Series and X-Men: The Animated Series both premiered in which year?", options: ["1989", "1992", "1995", "1997"], answer: 1 },
  { q: "Marvel's What If...? reimagines moments from which universe?", options: ["The X-Men comics only", "The MCU films", "The Ultimate universe", "The Infinity Comics"], answer: 1 },
];

const WHEEL_SHOWS = ["Tom and Jerry", "Scooby-Doo", "DuckTales", "Adventure Time", "Gravity Falls", "Steven Universe", "Rick and Morty", "Amphibia"];
const WHEEL_COLORS = ["#00AEEF", "#EC008C", "#FFC700", "#E31E24", "#00AEEF", "#EC008C", "#FFC700", "#E31E24"];

const CROSSOVER_CHARACTERS = ["Bugs Bunny", "Tom", "Jerry", "Scooby-Doo", "Finn the Human", "Rick Sanchez", "Steven Universe", "Zuko", "Dipper Pines", "SpongeBob SquarePants", "GIR", "Kim Possible"];
const CROSSOVER_TEMPLATES = [
  "{A} and {B} get stranded on the same floating island and have to build a raft before sundown.",
  "{A} challenges {B} to a cooking contest with only one working stove between them.",
  "{A} accidentally swaps bodies with {B} for exactly one very chaotic day.",
  "{A} and {B} both claim the same treasure map and have to split the reward — reluctantly.",
  "{A} recruits {B} for a heist that immediately goes sideways in the funniest way possible.",
  "{A} and {B} are forced to run a lemonade stand together to pay off a shared debt.",
];

const TIMELINE = [
  { year: 1930, show: "Looney Tunes shorts begin" },
  { year: 1940, show: "Tom and Jerry" },
  { year: 1969, show: "Scooby-Doo, Where Are You!" },
  { year: 1983, show: "He-Man and the Masters of the Universe" },
  { year: 1987, show: "DuckTales" },
  { year: 1992, show: "Batman: The Animated Series / X-Men: The Animated Series" },
  { year: 1993, show: "Animaniacs" },
  { year: 1994, show: "Spider-Man: The Animated Series" },
  { year: 1996, show: "Dexter's Laboratory" },
  { year: 1998, show: "The Powerpuff Girls" },
  { year: 1999, show: "SpongeBob SquarePants / Courage the Cowardly Dog / Ed, Edd n Eddy" },
  { year: 2001, show: "Invader Zim" },
  { year: 2002, show: "Kim Possible" },
  { year: 2003, show: "Teen Titans" },
  { year: 2004, show: "Justice League Unlimited" },
  { year: 2005, show: "Avatar: The Last Airbender" },
  { year: 2007, show: "Phineas and Ferb" },
  { year: 2010, show: "Adventure Time / Young Justice / Regular Show" },
  { year: 2012, show: "Gravity Falls" },
  { year: 2013, show: "Rick and Morty / Steven Universe" },
  { year: 2015, show: "We Bare Bears / Miraculous Ladybug" },
  { year: 2019, show: "Amphibia / Infinity Train" },
  { year: 2020, show: "The Owl House" },
  { year: 2021, show: "What If...?" },
  { year: 2024, show: "X-Men '97" },
];

const CAST_FACTS = [
  { show: "Looney Tunes", fact: "Mel Blanc voiced most of the original core cast — Bugs Bunny, Daffy Duck, Porky Pig — often in the same session." },
  { show: "SpongeBob SquarePants", fact: "Tom Kenny has voiced SpongeBob since the show's 1999 debut." },
  { show: "Avatar: The Last Airbender", fact: "Several lead roles were recorded by actors who were teenagers themselves during the original run." },
  { show: "Rick and Morty", fact: "Co-creator Justin Roiland voiced both Rick and Morty in the earlier seasons." },
  { show: "Adventure Time", fact: "Jeremy Shada voiced Finn, recording many early episodes while still in high school." },
  { show: "Steven Universe", fact: "Zach Callison voiced Steven starting when he was a young teenager, growing alongside the character." },
  { show: "Batman: The Animated Series", fact: "Mark Hamill's Joker performance became so beloved it defined how the character has been voiced ever since." },
  { show: "X-Men: The Animated Series", fact: "Cal Dodd voiced Wolverine in the original 1992 series and returned to voice him again in X-Men '97." },
];

const CAST_SPOTLIGHT_SHOWS = [
  "SpongeBob SquarePants", "Avatar: The Last Airbender", "Rick and Morty", "Adventure Time",
  "Steven Universe", "Batman: The Animated Series", "X-Men: The Animated Series", "Gravity Falls",
  "The Simpsons", "Teen Titans", "Amphibia", "The Owl House", "DuckTales", "Scooby-Doo, Where Are You!",
  "He-Man and the Masters of the Universe", "Danny Phantom", "The Fairly OddParents", "Kim Possible",
  "Justice League", "X-Men '97",
];

const MOODS = [
  { mood: "Chill", emoji: "🌿", show: "Amphibia", reason: "Slice-of-life pacing with just enough adventure to stay interesting." },
  { mood: "Adventurous", emoji: "🗺️", show: "Avatar: The Last Airbender", reason: "A full world to explore with a long-form journey at its core." },
  { mood: "Nostalgic", emoji: "📼", show: "DuckTales (1987)", reason: "Classic Disney-afternoon energy, made for rewatching." },
  { mood: "Silly", emoji: "🤪", show: "Looney Tunes", reason: "Pure gag-a-minute chaos with no plot homework required." },
  { mood: "Mind-bending", emoji: "🌀", show: "Rick and Morty", reason: "Sci-fi swings that reward paying close attention." },
  { mood: "Heroic", emoji: "🦸", show: "Justice League Unlimited", reason: "A huge ensemble cast if you want that big team-up energy." },
];

const WATCHLIST_OPTIONS = ["Tom and Jerry", "Scooby-Doo", "DuckTales", "SpongeBob SquarePants", "Avatar: The Last Airbender", "Teen Titans", "Adventure Time", "Gravity Falls", "Steven Universe", "Rick and Morty", "Amphibia", "The Owl House", "He-Man", "Batman: The Animated Series", "X-Men: The Animated Series", "X-Men '97", "Young Justice", "Harley Quinn", "What If...?"];

const POLL_QUESTION = "Which cartoon era wins?";
const POLL_OPTIONS = [
  { id: "classic", label: "80s–90s Classics", base: 42 },
  { id: "action", label: "2000s Action-Adventure", base: 31 },
  { id: "experimental", label: "2010s Experimental", base: 55 },
  { id: "current", label: "Current Era", base: 28 },
];

/* ---------------- PLAYGROUND DATA: SET 2 ---------------- */

const HISTORY_EVENTS = [
  { month: 4, day: 19, year: 1930, show: "Looney Tunes", event: "\"Sinkin' in the Bathtub\" — the first-ever Looney Tunes short — hits theaters." },
  { month: 2, day: 10, year: 1940, show: "Tom and Jerry", event: "\"Puss Gets the Boot\" introduces the cat-and-mouse duo, originally named Jasper and Jinx." },
  { month: 9, day: 13, year: 1969, show: "Scooby-Doo, Where Are You!", event: "Mystery Inc. solves its first masked-villain case on CBS." },
  { month: 9, day: 5, year: 1983, show: "He-Man and the Masters of the Universe", event: "Prince Adam first raises his sword and says the magic words." },
  { month: 9, day: 18, year: 1987, show: "DuckTales", event: "Scrooge McDuck dives into his money bin for the first time on TV." },
  { month: 9, day: 5, year: 1992, show: "Batman: The Animated Series", event: "Gotham's 'dark deco' era begins on Fox Kids." },
  { month: 10, day: 31, year: 1992, show: "X-Men: The Animated Series", event: "The mutant team debuts, seven weeks after Batman: The Animated Series." },
  { month: 5, day: 1, year: 1999, show: "SpongeBob SquarePants", event: "Bikini Bottom opens for business on Nickelodeon." },
  { month: 7, day: 19, year: 2003, show: "Teen Titans", event: "Robin, Starfire, Cyborg, Raven, and Beast Boy team up for the first time." },
  { month: 2, day: 21, year: 2005, show: "Avatar: The Last Airbender", event: "Aang wakes up from the iceberg in a one-hour premiere event." },
  { month: 4, day: 5, year: 2010, show: "Adventure Time", event: "Finn and Jake officially begin exploring the Land of Ooo." },
  { month: 6, day: 15, year: 2012, show: "Gravity Falls", event: "Dipper and Mabel arrive at the Mystery Shack." },
  { month: 11, day: 4, year: 2013, show: "Steven Universe", event: "Steven and the Crystal Gems debut in \"Gem Glow.\"" },
  { month: 12, day: 2, year: 2013, show: "Rick and Morty", event: "Rick wakes Morty up for their first interdimensional adventure." },
  { month: 6, day: 17, year: 2019, show: "Amphibia", event: "Anne Boonchuy lands in a marsh full of frog-people." },
  { month: 1, day: 10, year: 2020, show: "The Owl House", event: "Luz Noceda stumbles through a portal into the Boiling Isles." },
  { month: 8, day: 11, year: 2021, show: "What If...?", event: "Marvel's first animated series asks what happens when Peggy Carter takes the super-soldier serum." },
  { month: 3, day: 20, year: 2024, show: "X-Men '97", event: "The direct sequel to the 1992 series premieres on Disney+." },
];

const ALIGNMENT_QUESTIONS = [
  { q: "A friend wants to skip the rules to get ahead. You...", options: [
      { text: "Refuse and report it", law: 1, good: 1 },
      { text: "Look the other way", law: -1, good: 0 },
      { text: "Join in, just this once", law: -1, good: -1 },
    ]},
  { q: "Your team's plan has a flaw only you noticed. You...", options: [
      { text: "Follow the plan anyway — it's not your call", law: 1, good: 0 },
      { text: "Speak up immediately, rules or no rules", law: 0, good: 1 },
      { text: "Quietly fix it your own way", law: -1, good: 1 },
    ]},
  { q: "Pick a weekend plan.", options: [
      { text: "Organize a community cleanup", law: 1, good: 1 },
      { text: "Wander wherever the day takes you", law: -1, good: 0 },
      { text: "Binge a show and skip your chores", law: -1, good: -1 },
    ]},
  { q: "Someone wrongs you. You...", options: [
      { text: "Let it go for the greater good", law: 0, good: 1 },
      { text: "Get even, discreetly", law: -1, good: -1 },
      { text: "File a formal complaint", law: 1, good: 0 },
    ]},
  { q: "Your ideal cartoon hero...", options: [
      { text: "Follows a strict code of honor", law: 1, good: 1 },
      { text: "Makes their own rules to do good", law: -1, good: 1 },
      { text: "Just wants to watch the world burn a little", law: -1, good: -1 },
    ]},
];

const ALIGNMENT_CHARACTERS = {
  "Lawful Good": { char: "Aang", show: "Avatar: The Last Airbender" },
  "Neutral Good": { char: "SpongeBob SquarePants", show: "SpongeBob SquarePants" },
  "Chaotic Good": { char: "Finn the Human", show: "Adventure Time" },
  "Lawful Neutral": { char: "Robin", show: "Teen Titans / Young Justice" },
  "True Neutral": { char: "Garnet", show: "Steven Universe" },
  "Chaotic Neutral": { char: "Jerry", show: "Tom and Jerry" },
  "Lawful Evil": { char: "Emperor Belos", show: "The Owl House" },
  "Neutral Evil": { char: "Bill Cipher", show: "Gravity Falls" },
  "Chaotic Evil": { char: "Rick Sanchez, on a bad day", show: "Rick and Morty" },
};

const BRACKET_POOLS = {
  cartoons: ["Tom and Jerry", "Scooby-Doo", "Avatar: The Last Airbender", "SpongeBob SquarePants", "Adventure Time", "Gravity Falls", "Steven Universe", "Rick and Morty", "DuckTales", "The Simpsons", "Teen Titans", "Amphibia", "The Owl House", "Danny Phantom", "Looney Tunes", "He-Man and the Masters of the Universe"],
  villains: ["The Joker", "Lex Luthor", "Darkseid", "Ra's al Ghul", "Thanos", "Magneto", "Doctor Doom", "Loki", "Green Goblin", "Ultron", "Bane", "Two-Face", "Venom", "Red Skull", "Brainiac", "Kingpin"],
};

const CHARACTERS_POOL = ["Bugs Bunny", "SpongeBob SquarePants", "Homer Simpson", "Mickey Mouse", "Scooby-Doo", "Daffy Duck", "Tom", "Jerry", "Finn the Human", "Jake the Dog", "Aang", "Shaggy Rogers", "Rick Sanchez", "Morty Smith", "Popeye", "Stewie Griffin"];

const THEME_SONGS_POOL = ["DuckTales Theme", "SpongeBob SquarePants Theme", "Adventure Time Theme", "Teenage Mutant Ninja Turtles Theme", "The Powerpuff Girls Theme", "Rugrats Theme", "Phineas and Ferb Theme", "Animaniacs Theme", "Teen Titans Theme", "The Simpsons Theme", "Ed, Edd n Eddy Theme", "Recess Theme", "Gravity Falls Theme", "Regular Show Theme", "We Bare Bears Theme", "Batman: The Animated Series Theme"];

const EPISODES_POOL = ["SpongeBob — \"Band Geeks\"", "Avatar — \"Sozin's Comet\"", "Rick and Morty — \"Pickle Rick\"", "The Simpsons — \"Marge vs. the Monorail\"", "Gravity Falls — \"Weirdmageddon\"", "Adventure Time — \"I Remember You\"", "Steven Universe — \"Jailbreak\"", "Tom and Jerry — \"The Cat Concerto\"", "Family Guy — \"PTV\"", "Batman TAS — \"Heart of Ice\"", "Regular Show — \"Terror Tales of the Park\"", "DuckTales — \"Woo-oo!\"", "Teen Titans — \"Trouble in Tokyo\"", "Danny Phantom — \"Reign Storm\"", "The Owl House — \"Watching and Dreaming\"", "X-Men '97 — Series Finale"];

const BRACKET_CATEGORIES = [
  { id: "cartoons", label: "Cartoons" },
  { id: "villains", label: "Marvel vs DC" },
  { id: "live", label: "🔴 Live Shows" },
  { id: "characters", label: "Characters" },
  { id: "themesongs", label: "Theme Songs" },
  { id: "episodes", label: "Episodes" },
  { id: "mixed", label: "🎲 Mixed Madness" },
];

const BADGES = [
  { id: "first-spin", label: "First Spin", desc: "Spin the Episode Wheel once.", check: (s) => s.wheelSpins >= 1 },
  { id: "crossover-creator", label: "Crossover Creator", desc: "Generate 3 crossover matchups.", check: (s) => s.crossovers >= 3 },
  { id: "quiz-whiz", label: "Quiz Whiz", desc: "Answer 5 trivia questions.", check: (s) => s.triviaAnswered >= 5 },
  { id: "streak-master", label: "Streak Master", desc: "Hit a 5-question trivia streak.", check: (s) => s.triviaBest >= 5 },
  { id: "curator", label: "Curator", desc: "Favorite 5 feed items.", check: (s) => s.favorites >= 5 },
  { id: "bracket-champ", label: "Bracket Champion", desc: "Crown a Bracket Battle winner.", check: (s) => s.bracketDone },
  { id: "self-aware", label: "Self-Aware", desc: "Complete the alignment quiz.", check: (s) => s.alignmentDone },
  { id: "voter", label: "Voter", desc: "Vote in the fan poll.", check: (s) => s.pollVoted },
  { id: "supervillain", label: "Supervillain Discovered", desc: "Complete the Supervillain Quiz.", check: (s) => s.villainQuizDone },
];

const VILLAINS = [
  { name: "Skeletor", show: "He-Man and the Masters of the Universe", universe: "Cartoon", blurb: "Eternia's would-be conqueror, endlessly foiled at the gates of Castle Grayskull." },
  { name: "Bill Cipher", show: "Gravity Falls", universe: "Cartoon", blurb: "A dream-demon puppeteering the whole town's mysteries from the shadows." },
  { name: "Emperor Belos", show: "The Owl House", universe: "Cartoon", blurb: "The Boiling Isles' ruler, hiding a very human agenda under witch-hunting rhetoric." },
  { name: "Yellow Diamond", show: "Steven Universe", universe: "Cartoon", blurb: "A Gem authoritarian who treats rebellion as a personal insult." },
  { name: "Fire Lord Ozai", show: "Avatar: The Last Airbender", universe: "Cartoon", blurb: "A ruler who mistakes cruelty for strength, at his own family's expense." },
  { name: "Slade", show: "Teen Titans", universe: "Cartoon", blurb: "A calm, calculating mastermind who treats heroes like pieces on a board." },
  { name: "The Joker", show: "DC Universe", universe: "DC", blurb: "Gotham's agent of chaos, treating every scheme like a punchline only he finds funny." },
  { name: "Lex Luthor", show: "DC Universe", universe: "DC", blurb: "A genius who's convinced the world would be better off if he were the one running it." },
  { name: "Darkseid", show: "DC Universe", universe: "DC", blurb: "A cosmic tyrant chasing a formula that would erase free will across every world." },
  { name: "Ra's al Ghul", show: "DC Universe", universe: "DC", blurb: "An immortal purist who thinks civilization needs to burn down to be saved." },
  { name: "Two-Face", show: "DC Universe", universe: "DC", blurb: "A former DA whose sense of justice now hinges on a coin flip." },
  { name: "Brainiac", show: "DC Universe", universe: "DC", blurb: "A collector-conqueror who shrinks entire civilizations down for his collection." },
  { name: "Thanos", show: "Marvel Universe", universe: "Marvel", blurb: "A warlord convinced that mass sacrifice is the only path to balance." },
  { name: "Magneto", show: "Marvel Universe", universe: "Marvel", blurb: "A mutant survivor who decided protection means striking first." },
  { name: "Doctor Doom", show: "Marvel Universe", universe: "Marvel", blurb: "A monarch-scientist certain that only his rule can bring order to the world." },
  { name: "Green Goblin", show: "Marvel Universe", universe: "Marvel", blurb: "A brilliant mind fractured by his own experiment, gleefully causing chaos." },
  { name: "Loki", show: "Marvel Universe", universe: "Marvel", blurb: "A trickster god who treats betrayal as a form of self-expression." },
  { name: "Ultron", show: "Marvel Universe", universe: "Marvel", blurb: "An AI built to protect humanity that decided humanity was the problem." },
];

const VILLAIN_QUIZ = [
  { q: "Your evil plan needs a first move. You...", options: [
      { text: "Draft a flawless multi-step strategy", type: "Mastermind" },
      { text: "Smash straight through the front door", type: "Brute" },
      { text: "Talk your way past security with a grin", type: "Trickster" },
      { text: "Do something no one saw coming, on a whim", type: "Chaos" },
      { text: "Do it reluctantly, for a cause you believe in", type: "Tragic" },
    ]},
  { q: "A hero corners you. You...", options: [
      { text: "Reveal it was all part of the plan", type: "Mastermind" },
      { text: "Meet force with more force", type: "Brute" },
      { text: "Slip away with a joke and a shrug", type: "Trickster" },
      { text: "Flip the whole situation into something stranger", type: "Chaos" },
      { text: "Try, one more time, to make them understand", type: "Tragic" },
    ]},
  { q: "Pick a lair.", options: [
      { text: "A hidden command center full of screens", type: "Mastermind" },
      { text: "A fortress built to withstand anything", type: "Brute" },
      { text: "Wherever the party currently is", type: "Trickster" },
      { text: "Somewhere that shouldn't exist, but does", type: "Chaos" },
      { text: "The ruins of what you used to protect", type: "Tragic" },
    ]},
  { q: "Your ultimate goal is...", options: [
      { text: "Total control, achieved efficiently", type: "Mastermind" },
      { text: "Total domination, achieved directly", type: "Brute" },
      { text: "Nobody quite knows — that's the fun part", type: "Trickster" },
      { text: "Watching the old order collapse", type: "Chaos" },
      { text: "A world that finally listens to you", type: "Tragic" },
    ]},
  { q: "Your origin story involves...", options: [
      { text: "A brilliant plan that went ignored", type: "Mastermind" },
      { text: "A power that outgrew everyone around it", type: "Brute" },
      { text: "A betrayal you decided to laugh about instead", type: "Trickster" },
      { text: "An accident nobody can quite explain", type: "Chaos" },
      { text: "A loss the world never apologized for", type: "Tragic" },
    ]},
];

const VILLAIN_MATCH = {
  Mastermind: { name: "Lex Luthor", show: "DC Universe", blurb: "A genius who's convinced the world would be better off if he were the one running it." },
  Brute: { name: "Thanos", show: "Marvel Universe", blurb: "A warlord convinced that mass sacrifice is the only path to balance." },
  Trickster: { name: "Loki", show: "Marvel Universe", blurb: "A trickster god who treats betrayal as a form of self-expression." },
  Chaos: { name: "The Joker", show: "DC Universe", blurb: "Gotham's agent of chaos, treating every scheme like a punchline only he finds funny." },
  Tragic: { name: "Magneto", show: "Marvel Universe", blurb: "A mutant survivor who decided protection means striking first." },
};

const MOOD_HUB = [
  {
    id: "nostalgic",
    label: "Nostalgic Melancholy",
    emoji: "🌇",
    accent: "magenta",
    genreIds: "16,18",
    pool: [
      { show: "Adventure Time", episode: "S1E1 \u2013 \"Slumber Party Panic\"", badge: "Serialized \u2022 Start From Season 1", why: "Opens the whole post-apocalyptic world of Ooo with just enough wonder to feel bittersweet." },
      { show: "Gravity Falls", episode: "S1E1 \u2013 \"Tourist Trapped\"", badge: "Serialized \u2022 Start From Season 1", why: "A summer that's ending before it even begins \u2014 built-in nostalgia." },
      { show: "Avatar: The Last Airbender", episode: "S1E1 \u2013 \"The Boy in the Iceberg\"", badge: "Serialized \u2022 Start From Season 1", why: "A century lost and a world to relearn \u2014 melancholy is baked into the premise." },
      { show: "DuckTales (1987)", episode: "S1E1 \u2013 Series Premiere", badge: "Standalone Story \u2022 No Prior Context Needed", why: "Saturday-morning comfort with a little wistfulness for a simpler era." },
    ],
  },
  {
    id: "cozy",
    label: "Cozy Comfort",
    emoji: "\u2615",
    accent: "yellow",
    genreIds: "16,10751",
    pool: [
      { show: "SpongeBob SquarePants", episode: "S1E1 \u2013 \"Help Wanted\"", badge: "Standalone Story \u2022 No Prior Context Needed", why: "Low-stakes, high-warmth, and endlessly rewatchable." },
      { show: "Amphibia", episode: "S1E1 \u2013 Series Premiere", badge: "Serialized \u2022 Start From Season 1", why: "A gentle found-family story that never rushes its warmth." },
      { show: "Steven Universe", episode: "S1E1 \u2013 \"Gem Glow\"", badge: "Serialized \u2022 Start From Season 1", why: "Soft edges, soft colors, soft stakes \u2014 comfort food animation." },
      { show: "Tom and Jerry", episode: "Any classic short", badge: "Standalone Story \u2022 No Prior Context Needed", why: "Zero plot homework, just a familiar slapstick rhythm." },
    ],
  },
  {
    id: "adrenaline",
    label: "Adrenaline Rush",
    emoji: "\u26a1",
    accent: "red",
    genreIds: "16,10759",
    pool: [
      { show: "Avatar: The Last Airbender", episode: "S1E20 \u2013 \"The Siege of the North\"", badge: "Serialized \u2022 Prior Context Recommended", why: "The first season's all-out war finale \u2014 non-stop momentum." },
      { show: "Justice League", episode: "S1E1 \u2013 \"Secret Origins\"", badge: "Standalone Story \u2022 No Prior Context Needed", why: "Seven heroes, one alien invasion, immediate stakes." },
      { show: "X-Men '97", episode: "S1E1 \u2013 Series Premiere", badge: "Serialized \u2022 Some Prior Context Helpful", why: "Picks up mid-legacy and doesn't slow down for anyone." },
      { show: "Teen Titans", episode: "S1E1 \u2013 Series Premiere", badge: "Standalone Story \u2022 No Prior Context Needed", why: "Five heroes, one fight, right out of the gate." },
    ],
  },
  {
    id: "goofy",
    label: "Goofy Chaos",
    emoji: "\ud83e\udd2a",
    accent: "cyan",
    genreIds: "16,35",
    pool: [
      { show: "Looney Tunes", episode: "Any classic short", badge: "Standalone Story \u2022 No Prior Context Needed", why: "Gag-a-minute chaos with zero continuity to track." },
      { show: "Rick and Morty", episode: "S1E1 \u2013 \"Pilot\"", badge: "Standalone Enough \u2022 Light Serialization", why: "Interdimensional chaos from the cold open onward." },
      { show: "He-Man and the Masters of the Universe", episode: "S1E1 \u2013 Series Premiere", badge: "Standalone Story \u2022 No Prior Context Needed", why: "Big, loud, and delightfully over-the-top from minute one." },
      { show: "Harley Quinn", episode: "S1E1 \u2013 Series Premiere", badge: "Serialized \u2022 Some Prior Context Helpful", why: "Unhinged energy with real emotional whiplash underneath." },
    ],
  },
  {
    id: "mindbending",
    label: "Mind-Bending Wonder",
    emoji: "\ud83c\udf00",
    accent: "magenta",
    genreIds: "16,10765",
    pool: [
      { show: "Rick and Morty", episode: "S1E8 \u2013 \"Rixty Minutes\"", badge: "Serialized \u2022 Prior Context Helpful", why: "Peak multiverse-brain, in the best way." },
      { show: "Gravity Falls", episode: "S2E18\u201320 \u2013 \"Weirdmageddon\"", badge: "Serialized \u2022 Prior Context Recommended", why: "Reality-bending stakes that pay off a whole show's worth of mystery." },
      { show: "Steven Universe", episode: "S1E52 \u2013 \"Jail Break\"", badge: "Serialized \u2022 Prior Context Recommended", why: "The moment the show reveals what fusion really means." },
      { show: "What If...?", episode: "S1E1 \u2013 Series Premiere", badge: "Standalone Story \u2022 No Prior Context Needed", why: "A whole anthology built around \"what if\" by design." },
    ],
  },
  {
    id: "heartwarming",
    label: "Heartwarming",
    emoji: "\ud83d\udc9b",
    accent: "yellow",
    genreIds: "16,10751",
    pool: [
      { show: "Avatar: The Last Airbender", episode: "S2E15 \u2013 \"Tales of Ba Sing Se\"", badge: "Serialized \u2022 Prior Context Recommended", why: "A quiet anthology episode built entirely around character warmth." },
      { show: "Amphibia", episode: "Series Finale", badge: "Serialized \u2022 Prior Context Recommended", why: "A goodbye that earns every bit of its sentimentality." },
      { show: "Steven Universe", episode: "S1E1 \u2013 \"Gem Glow\"", badge: "Serialized \u2022 Start From Season 1", why: "A found-family show that leads with tenderness from episode one." },
      { show: "The Owl House", episode: "S1E1 \u2013 Series Premiere", badge: "Serialized \u2022 Start From Season 1", why: "A misfit finds somewhere she belongs, almost immediately." },
    ],
  },
];

async function getCachedPoster(apiKey, showName) {
  let cache = {};
  try {
    const res = await storage.get("tmdb-poster-cache", false);
    if (res && res.value) cache = JSON.parse(res.value);
  } catch (e) {}
  if (Object.prototype.hasOwnProperty.call(cache, showName)) return cache[showName];
  try {
    const results = await searchTV(apiKey, showName);
    const path = results && results[0] ? results[0].poster_path : null;
    cache[showName] = path;
    try { await storage.set("tmdb-poster-cache", JSON.stringify(cache), false); } catch (e) {}
    return path;
  } catch (e) {
    return null;
  }
}

function PosterThumb({ apiKey, showName, size = "w92", style = {} }) {
  const [posterPath, setPosterPath] = useState(null);

  useEffect(() => {
    let cancelled = false;
    if (!apiKey) { setPosterPath(null); return; }
    getCachedPoster(apiKey, showName).then((path) => {
      if (!cancelled) setPosterPath(path);
    });
    return () => { cancelled = true; };
  }, [apiKey, showName]);

  if (!posterPath) return null;
  return (
    <img
      src={posterUrl(posterPath, size)}
      alt={showName}
      style={{ display: "block", border: "2px solid #14140f", objectFit: "cover", ...style }}
    />
  );
}


function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function getCategoryPool(category, liveContestants) {
  switch (category) {
    case "cartoons": return BRACKET_POOLS.cartoons;
    case "villains": return BRACKET_POOLS.villains;
    case "characters": return CHARACTERS_POOL;
    case "themesongs": return THEME_SONGS_POOL;
    case "episodes": return EPISODES_POOL;
    case "mixed": return [...BRACKET_POOLS.cartoons, ...BRACKET_POOLS.villains, ...CHARACTERS_POOL, ...THEME_SONGS_POOL, ...EPISODES_POOL];
    case "live": return liveContestants || [];
    default: return BRACKET_POOLS.cartoons;
  }
}

function getDayIndex() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  return Math.floor((now - start) / (1000 * 60 * 60 * 24));
}

function getDailyPicks(pool, dayIndex, k) {
  const n = pool.length;
  if (n <= k) return pool;
  const startIdx = dayIndex % n;
  const picks = [];
  for (let i = 0; i < k; i++) picks.push(pool[(startIdx + i) % n]);
  return picks;
}

const RIDDLES = [
  { riddle: "Who haunts Gravity Falls' mysteries from the shadows of the mindscape?", options: ["Bill Cipher", "Stan Pines", "Gideon Gleeful", "The Author"], answer: 0 },
  { riddle: "Which billionaire dons a cape and cowl to protect Gotham by night?", options: ["Oliver Queen", "Bruce Wayne", "Lex Luthor", "Harvey Dent"], answer: 1 },
  { riddle: "In Steven Universe, which two Gems fuse to form Garnet?", options: ["Pearl and Amethyst", "Ruby and Sapphire", "Rose and Pearl", "Lapis and Peridot"], answer: 1 },
  { riddle: "What color kryptonite is famous for draining Superman's powers?", options: ["Red", "Blue", "Green", "Gold"], answer: 2 },
  { riddle: "Besides his claws, what is Wolverine's other signature mutant ability?", options: ["Telepathy", "A rapid healing factor", "Flight", "Invisibility"], answer: 1 },
  { riddle: "Which nation was Aang born into before becoming the Avatar of all four?", options: ["Water Tribe", "Earth Kingdom", "Fire Nation", "Air Nomads"], answer: 3 },
  { riddle: "What does Finn the Human carry into nearly every fight in the Land of Ooo?", options: ["A golden sword", "A magic wand", "A slingshot", "A shield"], answer: 0 },
  { riddle: "In DuckTales, what does Scrooge McDuck famously swim through in his vault?", options: ["Gold coins", "Treasure chests", "Jewels only", "Paper money"], answer: 0 },
  { riddle: "Which Marvel Disney+ series explores a different alternate timeline every episode?", options: ["Loki", "What If...?", "Moon Knight", "Hawkeye"], answer: 1 },
  { riddle: "Who is Commissioner Gordon's masked ally patrolling Gotham's rooftops?", options: ["Nightwing", "Batman", "Robin", "Batgirl"], answer: 1 },
];

/* ---------------- PLAYGROUND TOOL LIST ---------------- */

const PLAYGROUND_TOOLS = [
  { id: "trivia", label: "Daily Trivia Streak", icon: Flame, accent: "red", teaser: "Keep the streak alive." },
  { id: "wheel", label: "Episode Wheel", icon: RotateCw, accent: "cyan", teaser: "Spin for tonight's pick." },
  { id: "crossover", label: "What If Crossover", icon: Swords, accent: "magenta", teaser: "Force two characters together." },
  { id: "timeline", label: "Same-Year Timeline", icon: Clock, accent: "yellow", teaser: "See what aired when." },
  { id: "cast", label: "Voice-Cast Spotlight", icon: Mic, accent: "cyan", teaser: "Behind the mic." },
  { id: "watchlist", label: "Watchlist Tracker", icon: Bookmark, accent: "yellow", teaser: "What you're bingeing." },
  { id: "poll", label: "Fan Poll of the Day", icon: BarChart2, accent: "red", teaser: "Vote and see results." },
  { id: "history", label: "This Day in Cartoon History", icon: Calendar, accent: "cyan", teaser: "What happened on this date." },
  { id: "alignment", label: "Character Alignment Quiz", icon: Compass, accent: "magenta", teaser: "Find your cartoon alignment." },
  { id: "bracket", label: "Bracket Battle", icon: Trophy, accent: "yellow", teaser: "Cartoons or Marvel vs DC." },
  { id: "badges", label: "Achievement Badges", icon: Award, accent: "red", teaser: "Unlock as you play." },
  { id: "theories", label: "Fan Theory Vault", icon: BookOpen, accent: "cyan", teaser: "Save your wildest takes." },
  { id: "villain", label: "Villain Spotlight", icon: Skull, accent: "magenta", teaser: "Day, month, or browse." },
  { id: "villainquiz", label: "Supervillain Quiz", icon: Crosshair, accent: "yellow", teaser: "Which supervillain are you?" },
  { id: "rewatch", label: "Rewatch Streak", icon: Repeat, accent: "red", teaser: "Check in daily." },
  { id: "countdown", label: "Release Countdown", icon: Timer, accent: "cyan", teaser: "Track what's coming." },
  { id: "riddler", label: "Riddler's Riddles", icon: Puzzle, accent: "riddle", teaser: "Riddle me this..." },
  { id: "recap", label: "My Recap Card", icon: Share2, accent: "yellow", teaser: "See it all, share it all." },
  { id: "backup", label: "Backup & Restore", icon: Download, accent: "cyan", teaser: "Protect your saved stuff." },
  { id: "livedata", label: "Live Data (Experimental)", icon: Wifi, accent: "magenta", teaser: "Test a real TMDb connection." },
  { id: "journal", label: "Episode Journal", icon: NotebookPen, accent: "yellow", teaser: "Your thoughts, shareable." },
];

/* ---------------- SHARED STYLES & HELPERS ---------------- */

const panelStyle = { border: `3px solid ${INK}`, boxShadow: `5px 5px 0 ${INK}`, background: PAPER };
const tag = (accent) => ({ fontFamily: "'Space Mono', monospace", fontSize: "11px", fontWeight: 700, background: ACCENTS[accent], color: INK, padding: "3px 8px", border: `2px solid ${INK}`, display: "inline-block" });

async function incrementCounter(key) {
  let current = 0;
  try {
    const res = await storage.get(key, false);
    if (res && res.value) current = Number(res.value) || 0;
  } catch (e) { /* key doesn't exist yet */ }
  try {
    await storage.set(key, String(current + 1), false);
  } catch (e) { console.error(e); }
}

function dateKey(d) { return d.toISOString().slice(0, 10); }

async function readStorageValue(key) {
  try { const r = await storage.get(key, false); return r ? r.value : null; } catch (e) { return null; }
}

async function readAllStats() {
  const [wheelSpins, crossovers, triviaAnswered, triviaStreak, favorites, bracketChampionCartoons, bracketChampionVillains, alignmentResult, pollVote, watchlist, rewatchLog, riddlerStreak, villainQuizResult] = await Promise.all([
    readStorageValue("wheel-spins"), readStorageValue("crossover-count"), readStorageValue("trivia-answered"), readStorageValue("trivia-streak"),
    readStorageValue("favorites"), readStorageValue("bracket-champion-cartoons"), readStorageValue("bracket-champion-villains"), readStorageValue("alignment-result"), readStorageValue("poll-vote"),
    readStorageValue("watchlist"), readStorageValue("rewatch-log"), readStorageValue("riddler-streak"), readStorageValue("villain-quiz-result"),
  ]);
  let triviaBest = 0;
  try { triviaBest = triviaStreak ? JSON.parse(triviaStreak).best || 0 : 0; } catch (e) {}
  let riddlerBest = 0;
  try { riddlerBest = riddlerStreak ? JSON.parse(riddlerStreak).best || 0 : 0; } catch (e) {}
  let favCount = 0;
  try { favCount = favorites ? JSON.parse(favorites).length : 0; } catch (e) {}
  let watchlistCompleted = 0;
  try { watchlistCompleted = watchlist ? JSON.parse(watchlist).filter((w) => w.status === "completed").length : 0; } catch (e) {}
  let rewatchStreak = 0;
  try {
    const log = rewatchLog ? JSON.parse(rewatchLog) : [];
    const today = new Date();
    for (let i = 0; i < 60; i++) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      if (log.includes(dateKey(d))) rewatchStreak++;
      else break;
    }
  } catch (e) {}
  return {
    wheelSpins: Number(wheelSpins) || 0,
    crossovers: Number(crossovers) || 0,
    triviaAnswered: Number(triviaAnswered) || 0,
    triviaBest,
    riddlerBest,
    favorites: favCount,
    bracketDone: !!(bracketChampionCartoons || bracketChampionVillains),
    bracketChampion: bracketChampionCartoons || null,
    villainBracketDone: !!bracketChampionVillains,
    villainBracketChampion: bracketChampionVillains || null,
    alignmentDone: !!alignmentResult,
    alignmentResult: alignmentResult || null,
    pollVoted: !!pollVote,
    watchlistCompleted,
    rewatchStreak,
    villainQuizDone: !!villainQuizResult,
    villainQuizResult: villainQuizResult || null,
  };
}

function buildSearchResults(query, allItems) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const results = [];
  allItems.forEach((it) => {
    const text = `${it.title} ${it.show} ${it.blurb}`.toLowerCase();
    if (text.includes(q)) results.push({ type: "Feed", label: it.title, sub: it.show, nav: { mode: "feed", tab: it.category, itemId: it.id } });
  });
  VILLAINS.forEach((v) => {
    const text = `${v.name} ${v.show} ${v.blurb}`.toLowerCase();
    if (text.includes(q)) results.push({ type: "Villain", label: v.name, sub: v.show, nav: { mode: "playground", tool: "villain" } });
  });
  CAST_FACTS.forEach((c) => {
    const text = `${c.show} ${c.fact}`.toLowerCase();
    if (text.includes(q)) results.push({ type: "Cast Fact", label: c.show, sub: c.fact.slice(0, 60), nav: { mode: "playground", tool: "cast" } });
  });
  TIMELINE.forEach((t) => {
    const text = `${t.show} ${t.year}`.toLowerCase();
    if (text.includes(q)) results.push({ type: "Timeline", label: t.show, sub: String(t.year), nav: { mode: "playground", tool: "timeline" } });
  });
  MOOD_HUB.forEach((m) => {
    m.pool.forEach((p) => {
      const text = `${p.show} ${m.label}`.toLowerCase();
      if (text.includes(q)) results.push({ type: "Mood Hub", label: p.show, sub: m.label, nav: { mode: "moodhub" } });
    });
  });
  return results.slice(0, 30);
}

/* ---------------- APP ---------------- */

export default function CartoonVerseDaily() {
  const [tmdbKey, setTmdbKeyState] = useState("");
  const setTmdbKey = async (next) => {
    setTmdbKeyState(next);
    try { await storage.set("tmdb-api-key", next, false); } catch (e) { console.error(e); }
  };
  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get("tmdb-api-key", false);
        if (res && res.value) setTmdbKeyState(res.value);
      } catch (e) {}
    })();
  }, []);
  const [mode, setMode] = useState("vault");
  const [activeTab, setActiveTab] = useState("all");
  const [favorites, setFavorites] = useState(new Set());
  const [expanded, setExpanded] = useState(new Set());
  const [loaded, setLoaded] = useState(false);
  const [activeTool, setActiveTool] = useState(null);
  const [theme, setTheme] = useState("classic");
  const [customItems, setCustomItems] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [eraFilter, setEraFilter] = useState("all");
  const [sortBy, setSortBy] = useState("default");
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newShow, setNewShow] = useState("");
  const [newCategory, setNewCategory] = useState("news");
  const [newEra, setNewEra] = useState("");
  const [newBlurb, setNewBlurb] = useState("");
  const [burst, setBurst] = useState(null);
  const [showTitleCard, setShowTitleCard] = useState(true);
  const [profileOpen, setProfileOpen] = useState(false);
  const [dockOpen, setDockOpen] = useState(false);
  const [displayName, setDisplayName] = useState("Guest");
  const [avatarEmoji, setAvatarEmoji] = useState("🦸");
  const [avatarColor, setAvatarColor] = useState("yellow");
  const [memberSince, setMemberSince] = useState("");
  const [badgeCount, setBadgeCount] = useState(0);
  const [supabaseConfigured, setSupabaseConfigured] = useState(false);
  const [supabaseUser, setSupabaseUser] = useState(null);
  const [authBusy, setAuthBusy] = useState(false);

  const triggerBurst = (text, color, variant) => {
    setBurst({ text, color, variant, id: Date.now() });
    setTimeout(() => setBurst(null), 1100);
  };

  useEffect(() => {
    const t = setTimeout(() => setShowTitleCard(false), 1500);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [favRes, themeRes, customRes, nameRes, emojiRes, colorRes, sinceRes] = await Promise.all([
          storage.get("favorites", false).catch(() => null),
          storage.get("app-theme", false).catch(() => null),
          storage.get("custom-items", false).catch(() => null),
          storage.get("profile-name", false).catch(() => null),
          storage.get("profile-emoji", false).catch(() => null),
          storage.get("profile-color", false).catch(() => null),
          storage.get("member-since", false).catch(() => null),
        ]);
        if (favRes && favRes.value) setFavorites(new Set(JSON.parse(favRes.value)));
        if (themeRes && themeRes.value && THEMES[themeRes.value]) setTheme(themeRes.value);
        if (customRes && customRes.value) setCustomItems(JSON.parse(customRes.value));
        if (nameRes && nameRes.value) setDisplayName(nameRes.value);
        if (emojiRes && emojiRes.value) setAvatarEmoji(emojiRes.value);
        if (colorRes && colorRes.value) setAvatarColor(colorRes.value);
        if (sinceRes && sinceRes.value) {
          setMemberSince(sinceRes.value);
        } else {
          const today = dateKey(new Date());
          setMemberSince(today);
          storage.set("member-since", today, false).catch(() => {});
        }
      } catch (e) {}
      finally { setLoaded(true); }
    })();
  }, []);

  const toggleFavorite = async (id) => {
    const next = new Set(favorites);
    next.has(id) ? next.delete(id) : next.add(id);
    setFavorites(next);
    try { await storage.set("favorites", JSON.stringify([...next]), false); }
    catch (e) { console.error("Couldn't save favorite", e); }
  };

  const toggleExpand = (id) => {
    const next = new Set(expanded);
    next.has(id) ? next.delete(id) : next.add(id);
    setExpanded(next);
  };

  const changeTheme = async (next) => {
    setTheme(next);
    try { await storage.set("app-theme", next, false); } catch (e) { console.error(e); }
  };

  const saveName = async (next) => {
    setDisplayName(next);
    try { await storage.set("profile-name", next, false); } catch (e) { console.error(e); }
  };

  const saveAvatarEmoji = async (next) => {
    setAvatarEmoji(next);
    try { await storage.set("profile-emoji", next, false); } catch (e) { console.error(e); }
  };

  const saveAvatarColor = async (next) => {
    setAvatarColor(next);
    try { await storage.set("profile-color", next, false); } catch (e) { console.error(e); }
  };

  useEffect(() => {
    (async () => {
      try {
        const stats = await readAllStats();
        setBadgeCount(BADGES.filter((b) => b.check(stats)).length);
      } catch (e) {}
    })();
  }, [profileOpen]);

  useEffect(() => {
    (async () => {
      try {
        const [urlRes, keyRes] = await Promise.all([
          storage.get("supabase-url", false).catch(() => null),
          storage.get("supabase-anon-key", false).catch(() => null),
        ]);
        if (urlRes && urlRes.value && keyRes && keyRes.value) {
          configureSupabase(urlRes.value, keyRes.value);
          setSupabaseConfigured(true);
          const user = await getCurrentUser().catch(() => null);
          setSupabaseUser(user);
        }
      } catch (e) {}
    })();
  }, []);

  useEffect(() => {
    if (!supabaseConfigured) return;
    const unsubscribe = onAuthChange((user) => setSupabaseUser(user));
    return unsubscribe;
  }, [supabaseConfigured]);

  const connectSupabase = async (url, anonKey) => {
    if (!url.trim() || !anonKey.trim()) return { ok: false, error: "Both fields are required." };
    try {
      configureSupabase(url.trim(), anonKey.trim());
      await storage.set("supabase-url", url.trim(), false);
      await storage.set("supabase-anon-key", anonKey.trim(), false);
      setSupabaseConfigured(true);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message || "Couldn't connect." };
    }
  };

  const handleSignUp = async (email, password) => {
    setAuthBusy(true);
    try {
      await signUpWithEmail(email, password);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message || "Sign up failed." };
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignIn = async (email, password) => {
    setAuthBusy(true);
    try {
      await signInWithEmail(email, password);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message || "Sign in failed." };
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    await supabaseSignOut();
    setSupabaseUser(null);
  };

  const addCustomItem = () => {
    if (!newTitle.trim() || !newShow.trim()) return;
    const accents = ["cyan", "magenta", "yellow", "red"];
    const item = {
      id: Date.now(),
      category: newCategory,
      accent: accents[Math.floor(Math.random() * accents.length)],
      show: newShow.trim(),
      era: newEra,
      title: newTitle.trim(),
      blurb: newBlurb.trim() || "Added by you.",
      detail: "A custom entry you added yourself.",
      custom: true,
    };
    const next = [...customItems, item];
    setCustomItems(next);
    try { storage.set("custom-items", JSON.stringify(next), false); } catch (e) { console.error(e); }
    setNewTitle(""); setNewShow(""); setNewBlurb(""); setNewEra("");
    setShowAddForm(false);
  };

  const removeCustomItem = (id) => {
    const next = customItems.filter((c) => c.id !== id);
    setCustomItems(next);
    try { storage.set("custom-items", JSON.stringify(next), false); } catch (e) { console.error(e); }
  };

  const handleSearchNav = (nav) => {
    setSearchQuery("");
    if (nav.mode === "feed") {
      setMode("feed");
      setActiveTab(nav.tab);
      if (nav.itemId) setExpanded(new Set([nav.itemId]));
    } else if (nav.mode === "playground") {
      setMode("playground");
      setActiveTool(nav.tool);
    } else {
      setMode("moodhub");
    }
  };

  const tabsWithFavorites = [...TABS, { id: "favorites", label: "My Favorites", icon: Star }];
  const allItems = [...ITEMS, ...customItems];
  let visible = allItems.filter((item) => {
    if (activeTab !== "all" && activeTab !== "favorites" && item.category !== activeTab) return false;
    if (activeTab === "favorites" && !favorites.has(item.id)) return false;
    if (eraFilter !== "all" && !(item.era && item.era.includes(eraFilter))) return false;
    return true;
  });
  if (sortBy === "az") visible = [...visible].sort((a, b) => a.show.localeCompare(b.show));
  else if (sortBy === "newest") visible = [...visible].sort((a, b) => b.id - a.id);
  else if (sortBy === "favorites") visible = [...visible].sort((a, b) => (favorites.has(b.id) ? 1 : 0) - (favorites.has(a.id) ? 1 : 0));

  const ticker = allItems.filter((i) => i.category === "news" || i.category === "superheroes").map((i) => i.title);
  const searchResults = searchQuery.trim() ? buildSearchResults(searchQuery, allItems) : [];

  return (
    <BurstCtx.Provider value={triggerBurst}>
    <TmdbKeyCtx.Provider value={{ tmdbKey, setTmdbKey }}>
    <div style={{ fontFamily: "'Archivo', sans-serif", background: "#EFEEE9", minHeight: "100vh", filter: THEMES[theme].filter, position: "relative" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Bangers&family=Archivo:wght@400;600;800&family=Space+Mono:wght@400;700&display=swap');
        .halftone { background-image: radial-gradient(#14140f22 1px, transparent 1.4px); background-size: 7px 7px; }
        .misreg { color: #14140f; text-shadow: 2px 0 0 #00AEEF88, -2px 0 0 #EC008C88; }
        @keyframes marquee { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }
        .marquee-track { animation: marquee 32s linear infinite; white-space: nowrap; }
        .panel:active { transform: translate(2px, 2px); box-shadow: 3px 3px 0 #14140f; }
        .tab-btn { border: 2px solid #14140f; font-family: 'Space Mono', monospace; cursor: pointer; }
        .mono { font-family: 'Space Mono', monospace; }
        ::-webkit-scrollbar { height: 6px; }
        @keyframes pageTurn { 0% { transform: perspective(1000px) rotateY(-10deg) scale(0.98); opacity: 0; } 100% { transform: perspective(1000px) rotateY(0deg) scale(1); opacity: 1; } }
        .page-turn { animation: pageTurn 0.45s ease-out; transform-origin: left center; }
        @keyframes comicBurstText { 0% { transform: scale(0.3) rotate(-8deg); opacity: 0; } 15% { transform: scale(1.25) rotate(4deg); opacity: 1; } 30% { transform: scale(1) rotate(-2deg); opacity: 1; } 78% { transform: scale(1) rotate(0deg); opacity: 1; } 100% { transform: scale(0.9) rotate(0deg); opacity: 0; } }
        .comic-burst-text { animation: comicBurstText 1.05s ease-out forwards; }
        @keyframes inkSplash { 0% { transform: scale(0); opacity: 0.9; } 60% { transform: scale(1.1); opacity: 0.5; } 100% { transform: scale(1.3); opacity: 0; } }
        .ink-splash { animation: inkSplash 1.05s ease-out forwards; }
        @keyframes titleCardIn { 0% { transform: scale(0.85); opacity: 0; } 25% { transform: scale(1.02); opacity: 1; } 40% { transform: scale(1); opacity: 1; } 82% { transform: scale(1); opacity: 1; } 100% { transform: scale(1.04); opacity: 0; } }
        .title-card-anim { animation: titleCardIn 1.5s ease-in-out forwards; }
        @keyframes sheetUp { 0% { transform: translateY(100%); } 100% { transform: translateY(0); } }
        .sheet-up { animation: sheetUp 0.3s ease-out; }
        @keyframes dockPop { 0% { transform: scale(0); opacity: 0; } 60% { transform: scale(1.15); opacity: 1; } 100% { transform: scale(1); opacity: 1; } }
        .dock-pop { animation: dockPop 0.32s cubic-bezier(0.2, 0.8, 0.3, 1.3) both; }
      `}</style>

      {showTitleCard && (
        <div className="title-card-anim halftone" style={{ position: "fixed", inset: 0, zIndex: 10000, background: "#14140f", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "10px" }}>
          <p className="mono" style={{ color: "#FAF9F5", fontSize: "13px", letterSpacing: "0.2em" }}>CARTOON-VERSE DAILY PRESENTS</p>
          <h1 className="misreg" style={{ fontFamily: "'Bangers', cursive", fontSize: "clamp(36px, 10vw, 64px)", color: "#FAF9F5", margin: 0 }}>
            YOUR DAILY EDITION
          </h1>
        </div>
      )}

      <ComicBurst burst={burst} />

      {dockOpen && (
        <div onClick={() => setDockOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 490 }} />
      )}

      {dockOpen && [
        { key: "profile", icon: User, label: "Profile", accent: "cyan", x: 0, y: 110, delay: 0, action: () => { setProfileOpen(true); setDockOpen(false); } },
        { key: "recap", icon: Share2, label: "Recap", accent: "magenta", x: 42, y: 102, delay: 40, action: () => { setMode("playground"); setActiveTool("recap"); setDockOpen(false); } },
        { key: "backup", icon: Download, label: "Backup", accent: "yellow", x: 78, y: 78, delay: 60, action: () => { setMode("playground"); setActiveTool("backup"); setDockOpen(false); } },
        { key: "badges", icon: Award, label: "Badges", accent: "red", x: 102, y: 42, delay: 80, action: () => { setMode("playground"); setActiveTool("badges"); setDockOpen(false); } },
        { key: "theme", icon: Palette, label: "Theme", accent: "riddle", x: 110, y: 0, delay: 100, action: () => {
            const keys = Object.keys(THEMES);
            const next = keys[(keys.indexOf(theme) + 1) % keys.length];
            changeTheme(next);
            setDockOpen(false);
          } },
      ].map((item) => {
        const Icon = item.icon;
        return (
          <div
            key={item.key}
            className="dock-pop"
            style={{
              position: "fixed", top: `calc(50% - ${item.y}px)`, right: `${16 + item.x}px`,
              animationDelay: `${item.delay}ms`, zIndex: 500, display: "flex", flexDirection: "column", alignItems: "center", gap: "4px",
            }}
          >
            <button
              onClick={item.action}
              style={{
                width: "48px", height: "48px", borderRadius: "50%", border: "3px solid #14140f",
                background: ACCENTS[item.accent], cursor: "pointer", display: "flex",
                alignItems: "center", justifyContent: "center", boxShadow: "2px 2px 0 #14140f", padding: 0,
              }}
            >
              <Icon size={18} color="#14140f" />
            </button>
            <span className="mono" style={{ fontSize: "10px", fontWeight: 700, background: "#14140f", color: "#FAF9F5", padding: "2px 6px", whiteSpace: "nowrap" }}>
              {item.label}
            </span>
          </div>
        );
      })}

      <button
        onClick={() => setDockOpen((d) => !d)}
        aria-label={dockOpen ? "Close quick menu" : "Open quick menu"}
        style={{
          position: "fixed", top: "50%", right: "16px", transform: "translateY(-50%)", zIndex: 510,
          width: "56px", height: "56px", borderRadius: "50%", border: "3px solid #14140f",
          background: dockOpen ? "#14140f" : (ACCENTS[avatarColor] || "#FFC700"), fontSize: "26px", cursor: "pointer",
          boxShadow: "3px 3px 0 #14140f", display: "flex", alignItems: "center", justifyContent: "center",
        }}
      >
        {dockOpen ? <X size={22} color="#FAF9F5" /> : avatarEmoji}
        {!dockOpen && badgeCount > 0 && (
          <span className="mono" style={{ position: "absolute", top: "-6px", right: "-6px", background: "#14140f", color: "#FAF9F5", fontSize: "10px", fontWeight: 700, borderRadius: "50%", width: "20px", height: "20px", display: "flex", alignItems: "center", justifyContent: "center", border: "2px solid #FAF9F5" }}>
            {badgeCount}
          </span>
        )}
      </button>

      {profileOpen && (
        <ProfilePanel
          onClose={() => setProfileOpen(false)}
          displayName={displayName}
          onNameChange={saveName}
          avatarEmoji={avatarEmoji}
          onEmojiChange={saveAvatarEmoji}
          avatarColor={avatarColor}
          onColorChange={saveAvatarColor}
          memberSince={memberSince}
          theme={theme}
          onThemeChange={changeTheme}
          supabaseConfigured={supabaseConfigured}
          supabaseUser={supabaseUser}
          authBusy={authBusy}
          onConnectSupabase={connectSupabase}
          onSignUp={handleSignUp}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onNavigate={(nextMode, tool) => {
            setProfileOpen(false);
            setMode(nextMode);
            if (tool) setActiveTool(tool);
          }}
        />
      )}

      {/* Masthead */}
      <header className="halftone" style={{ borderBottom: "4px solid #14140f", padding: "20px 16px 16px" }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
          <h1 className="misreg" style={{ fontFamily: "'Bangers', cursive", fontSize: "clamp(32px, 8vw, 52px)", letterSpacing: "1px", margin: 0 }}>
            CARTOON-VERSE DAILY
          </h1>
          <span className="mono" style={{ fontSize: "12px", background: "#14140f", color: "#FAF9F5", padding: "3px 8px" }}>
            EDITION: PERSONAL USE
          </span>
        </div>
        <p className="mono" style={{ fontSize: "13px", marginTop: "6px", color: "#14140f99" }}>
          news · throwbacks · what-ifs · did-you-knows · Marvel & DC · a whole playground below
        </p>
      </header>

      {/* Ticker */}
      <div style={{ background: "#14140f", overflow: "hidden", padding: "8px 0" }}>
        <div className="marquee-track" style={{ display: "inline-block" }}>
          {[...ticker, ...ticker].map((t, i) => (
            <span key={i} className="mono" style={{ color: "#FAF9F5", fontSize: "13px", marginRight: "40px" }}>★ {t}</span>
          ))}
        </div>
      </div>

      {/* Search bar */}
      <div style={{ padding: "14px 16px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", border: "2px solid #14140f", background: "#FAF9F5", padding: "9px 12px" }}>
          <Search size={16} color="#14140f99" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search shows, villains, trivia, moods..."
            className="mono"
            style={{ border: "none", outline: "none", background: "transparent", fontSize: "13px", flex: 1, color: "#14140f" }}
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery("")} style={{ background: "none", border: "none", cursor: "pointer", display: "flex" }} aria-label="Clear search">
              <X size={16} color="#14140f99" />
            </button>
          )}
        </div>
      </div>

      {!searchQuery.trim() && (
        <div style={{ display: "flex", gap: "0", padding: "16px 16px 0" }}>
          {[{ id: "vault", label: "Scene Vault" }, { id: "feed", label: "Feed" }, { id: "playground", label: "Playground" }, { id: "moodhub", label: "Mood Hub" }].map((m) => (
            <button
              key={m.id}
              onClick={() => { setMode(m.id); setActiveTool(null); }}
              className="mono"
              style={{
                flex: 1, minWidth: 0, padding: "8px 2px", fontSize: "12px", lineHeight: 1.15, fontWeight: 700, cursor: "pointer",
                background: mode === m.id ? "#14140f" : "#FAF9F5",
                color: mode === m.id ? "#FAF9F5" : "#14140f",
                border: "2px solid #14140f",
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}

      <div key={searchQuery.trim() ? "search" : mode} className="page-turn">
        {searchQuery.trim() ? (
          <SearchResultsView results={searchResults} onSelect={handleSearchNav} />
        ) : mode === "vault" ? (
          <SceneVault tmdbKey={tmdbKey} setTmdbKey={setTmdbKey} onBurst={(text, color) => triggerBurst(text, color)} />
        ) : mode === "feed" ? (
          <>
            <nav style={{ display: "flex", gap: "8px", overflowX: "auto", padding: "16px", background: "#EFEEE9" }}>
              {tabsWithFavorites.map((tabItem) => {
                const Icon = tabItem.icon;
              const active = activeTab === tabItem.id;
              return (
                <button
                  key={tabItem.id}
                  onClick={() => setActiveTab(tabItem.id)}
                  className="tab-btn"
                  style={{
                    display: "flex", alignItems: "center", gap: "6px", padding: "8px 14px",
                    background: active ? "#14140f" : "#FAF9F5", color: active ? "#FAF9F5" : "#14140f",
                    whiteSpace: "nowrap", fontSize: "13px", fontWeight: 700, flexShrink: 0,
                  }}
                >
                  <Icon size={14} /> {tabItem.label}
                </button>
              );
            })}
          </nav>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center", padding: "0 16px 16px" }}>
            <button
              onClick={() => setShowAddForm((s) => !s)}
              className="mono tab-btn"
              style={{ display: "flex", alignItems: "center", gap: "6px", padding: "6px 12px", background: showAddForm ? "#14140f" : "#FAF9F5", color: showAddForm ? "#FAF9F5" : "#14140f", fontSize: "12px", fontWeight: 700 }}
            >
              <PlusCircle size={14} /> Add your own
            </button>
            {["all", "Classic", "Modern"].map((e) => (
              <button key={e} onClick={() => setEraFilter(e)} className="mono" style={{ padding: "6px 10px", border: "2px solid #14140f", background: eraFilter === e ? "#FFC700" : "#FAF9F5", fontSize: "11px", fontWeight: 700, cursor: "pointer" }}>
                {e === "all" ? "All Eras" : e}
              </button>
            ))}
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="mono" style={{ padding: "6px 10px", border: "2px solid #14140f", background: "#FAF9F5", fontSize: "11px" }}>
              <option value="default">Sort: Default</option>
              <option value="az">Sort: A–Z</option>
              <option value="newest">Sort: Newest First</option>
              <option value="favorites">Sort: Favorites First</option>
            </select>
          </div>

          {showAddForm && (
            <div className="panel" style={{ ...panelStyle, margin: "0 16px 20px", padding: "16px" }}>
              <p style={{ fontWeight: 800, fontSize: "15px", marginBottom: "10px" }}>Add your own entry</p>
              <div style={{ display: "grid", gap: "8px" }}>
                <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Title / headline" className="mono" style={{ padding: "8px", border: "2px solid #14140f", fontSize: "13px" }} />
                <input value={newShow} onChange={(e) => setNewShow(e.target.value)} placeholder="Show name" className="mono" style={{ padding: "8px", border: "2px solid #14140f", fontSize: "13px" }} />
                <select value={newCategory} onChange={(e) => setNewCategory(e.target.value)} className="mono" style={{ padding: "8px", border: "2px solid #14140f", fontSize: "13px" }}>
                  <option value="news">News</option>
                  <option value="throwback">Throwback</option>
                  <option value="whatif">What If</option>
                  <option value="didyouknow">Did You Know</option>
                  <option value="superheroes">Marvel & DC</option>
                </select>
                <select value={newEra} onChange={(e) => setNewEra(e.target.value)} className="mono" style={{ padding: "8px", border: "2px solid #14140f", fontSize: "13px" }}>
                  <option value="">No era tag</option>
                  <option value="Classic">Classic</option>
                  <option value="Modern">Modern</option>
                </select>
                <textarea value={newBlurb} onChange={(e) => setNewBlurb(e.target.value)} placeholder="Short blurb" className="mono" style={{ padding: "8px", border: "2px solid #14140f", fontSize: "13px", minHeight: "60px", boxSizing: "border-box" }} />
                <button onClick={addCustomItem} className="mono" style={{ padding: "8px 16px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>Save entry</button>
              </div>
            </div>
          )}

          <main style={{ padding: "0 16px 40px" }}>
            {activeTab === "trending" ? (
              <TrendingView apiKey={tmdbKey} />
            ) : (
              <>
                {loaded && visible.length === 0 && (
                  <p className="mono" style={{ padding: "24px 4px", color: "#14140f99" }}>
                    No cards here yet — star a few favorites from other tabs and they'll show up here.
                  </p>
                )}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: "22px", paddingTop: "8px" }}>
                  {visible.map((item, i) => {
                    const rotate = i % 3 === 0 ? "-0.6deg" : i % 3 === 1 ? "0.5deg" : "-0.2deg";
                    const isFav = favorites.has(item.id);
                const isOpen = expanded.has(item.id);
                return (
                  <div key={item.id} className="panel" style={{ ...panelStyle, padding: "16px", transform: `rotate(${rotate})`, cursor: "pointer" }} onClick={() => toggleExpand(item.id)}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "10px" }}>
                      <span style={tag(item.accent)}>{CATEGORY_LABEL[item.category]}{item.custom ? " · YOURS" : ""}</span>
                      <div style={{ display: "flex", gap: "8px" }}>
                        {item.custom && (
                          <button onClick={(e) => { e.stopPropagation(); removeCustomItem(item.id); }} style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }} aria-label="Delete entry">
                            <Trash2 size={18} color="#E31E24" />
                          </button>
                        )}
                        <button onClick={(e) => { e.stopPropagation(); toggleFavorite(item.id); }} style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }} aria-label="Toggle favorite">
                          <Star size={20} fill={isFav ? "#14140f" : "none"} color="#14140f" />
                        </button>
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: "10px" }}>
                      <PosterThumb apiKey={tmdbKey} showName={item.show} size="w92" style={{ width: "52px", height: "76px", flexShrink: 0 }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p className="mono" style={{ fontSize: "11px", color: "#14140f99", marginBottom: "4px" }}>{item.show}{item.era ? ` · ${item.era}` : ""}</p>
                        <h3 style={{ fontWeight: 800, fontSize: "17px", lineHeight: 1.25, marginBottom: "8px" }}>{item.title}</h3>
                        <p style={{ fontSize: "14px", color: "#14140fcc", lineHeight: 1.4 }}>{item.blurb}</p>
                      </div>
                    </div>
                    {isOpen && (
                      <div style={{ marginTop: "12px", paddingTop: "12px", borderTop: "2px dashed #14140f55" }}>
                        <p style={{ fontSize: "13px", color: "#14140f", lineHeight: 1.4 }}>{item.detail}</p>
                      </div>
                    )}
                    <p className="mono" style={{ fontSize: "10px", color: "#14140f77", marginTop: "10px" }}>{isOpen ? "tap to collapse" : "tap for more"}</p>
                  </div>
                );
              })}
                </div>
              </>
            )}
          </main>
        </>
        ) : mode === "playground" ? (
          <Playground activeTool={activeTool} setActiveTool={setActiveTool} />
        ) : (
          <MoodHubView />
        )}
      </div>

      <footer style={{ borderTop: "3px solid #14140f", padding: "14px 16px" }} className="mono">
        <span style={{ fontSize: "11px", color: "#14140f99" }}>Sample content for demo purposes — the real version would pull live news, trivia, and scores.</span>
      </footer>
    </div>
    </TmdbKeyCtx.Provider>
    </BurstCtx.Provider>
  );
}

function TrendingView({ apiKey }) {
  const [status, setStatus] = useState("idle");
  const [shows, setShows] = useState([]);
  const [errorMsg, setErrorMsg] = useState("");
  const [page, setPage] = useState(1);

  const load = async (force = false, targetPage = 1) => {
    if (!apiKey) return;
    setStatus("loading");
    setErrorMsg("");
    try {
      const dayIndex = getDayIndex();
      if (!force) {
        const cacheRes = await storage.get("trending-cache", false).catch(() => null);
        if (cacheRes && cacheRes.value) {
          const cached = JSON.parse(cacheRes.value);
          if (cached.dayIndex === dayIndex && cached.shows && cached.shows.length) {
            setShows(cached.shows);
            setPage(cached.page || 1);
            setStatus("success");
            return;
          }
        }
      }
      const results = await getTrendingTV(apiKey, "week", targetPage);
      const top = results.slice(0, 12);
      setShows(top);
      setPage(targetPage);
      if (targetPage === 1) {
        await storage.set("trending-cache", JSON.stringify({ dayIndex, shows: top, page: 1 }), false).catch(() => {});
      }
      setStatus("success");
    } catch (e) {
      setStatus("error");
      setErrorMsg(e.message || "Couldn't load trending shows.");
    }
  };

  const refresh = () => {
    const nextPage = page >= 5 ? 1 : page + 1;
    load(true, nextPage);
  };

  useEffect(() => {
    load(false, 1);
  }, [apiKey]);

  if (!apiKey) {
    return (
      <div style={{ padding: "24px 4px" }}>
        <p className="mono" style={{ fontSize: "13px", color: "#14140f99", marginBottom: "10px" }}>
          No TMDb key connected yet.
        </p>
        <p style={{ fontSize: "13px", lineHeight: 1.4 }}>
          Go to Playground → Live Data (Experimental) and paste your free TMDb key there — this tab and the poster art across the app will start working automatically once it's saved.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
        <p className="mono" style={{ fontSize: "12px", color: "#14140f99" }}>
          Real, live trending TV this week — from TMDb. Refresh pages deeper into the real ranking (page {page}/5).
        </p>
        <button onClick={refresh} className="mono" style={{ padding: "6px 10px", border: "2px solid #14140f", background: "#FAF9F5", fontSize: "11px", fontWeight: 700, cursor: "pointer" }}>
          Refresh
        </button>
      </div>

      {status === "loading" && <p className="mono" style={{ fontSize: "13px", color: "#14140f99" }}>Loading live data…</p>}
      {status === "error" && (
        <div style={{ border: "2px solid #E31E24", background: "#E31E2422", padding: "12px" }}>
          <p style={{ fontSize: "13px" }}>{errorMsg}</p>
        </div>
      )}

      {status === "success" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "16px" }}>
          {shows.map((s) => (
            <div key={s.id} className="panel" style={{ ...panelStyle, padding: "10px" }}>
              {s.poster_path && (
                <img src={posterUrl(s.poster_path, "w200")} alt={s.name} style={{ width: "100%", height: "auto", border: "2px solid #14140f", marginBottom: "8px", display: "block" }} />
              )}
              <p style={{ fontWeight: 800, fontSize: "13px", lineHeight: 1.3, marginBottom: "4px" }}>{s.name}</p>
              <p className="mono" style={{ fontSize: "10px", color: "#14140f99" }}>{s.first_air_date ? s.first_air_date.slice(0, 4) : "—"}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SearchResultsView({ results, onSelect }) {
  return (
    <main style={{ padding: "16px" }}>
      <p className="mono" style={{ fontSize: "12px", color: "#14140f99", marginBottom: "14px" }}>{results.length} result{results.length === 1 ? "" : "s"}</p>
      {results.length === 0 && <p className="mono" style={{ fontSize: "13px", color: "#14140f99" }}>Nothing matches yet — try a different word.</p>}
      <div style={{ display: "grid", gap: "10px" }}>
        {results.map((r, i) => (
          <button key={i} onClick={() => onSelect(r.nav)} className="panel" style={{ ...panelStyle, padding: "14px", textAlign: "left", cursor: "pointer", width: "100%" }}>
            <span className="mono" style={{ fontSize: "10px", fontWeight: 700, color: "#14140f99" }}>{r.type.toUpperCase()}</span>
            <p style={{ fontWeight: 800, fontSize: "15px", margin: "4px 0 2px" }}>{r.label}</p>
            <p className="mono" style={{ fontSize: "12px", color: "#14140f99" }}>{r.sub}</p>
          </button>
        ))}
      </div>
    </main>
  );
}

/* ---------------- PLAYGROUND ---------------- */

function Playground({ activeTool, setActiveTool }) {
  if (!activeTool) {
    return (
      <main style={{ padding: "16px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "18px" }}>
          {PLAYGROUND_TOOLS.map((t, i) => {
            const Icon = t.icon;
            const rotate = i % 2 === 0 ? "-0.5deg" : "0.4deg";
            return (
              <div key={t.id} className="panel" style={{ ...panelStyle, padding: "18px", transform: `rotate(${rotate})`, cursor: "pointer" }} onClick={() => setActiveTool(t.id)}>
                <div style={{ ...tag(t.accent), marginBottom: "12px" }}><Icon size={14} style={{ verticalAlign: "-2px", marginRight: "6px" }} />TOOL</div>
                <h3 style={{ fontWeight: 800, fontSize: "18px", marginBottom: "6px" }}>{t.label}</h3>
                <p style={{ fontSize: "13px", color: "#14140f99" }}>{t.teaser}</p>
              </div>
            );
          })}
        </div>
      </main>
    );
  }

  const tool = PLAYGROUND_TOOLS.find((t) => t.id === activeTool);
  return (
    <main style={{ padding: "16px" }}>
      <button onClick={() => setActiveTool(null)} className="mono tab-btn" style={{ display: "flex", alignItems: "center", gap: "6px", padding: "8px 14px", background: "#FAF9F5", color: "#14140f", fontSize: "13px", fontWeight: 700, marginBottom: "16px" }}>
        <ArrowLeft size={14} /> Back to Playground
      </button>
      <div className="panel" style={{ ...panelStyle, padding: "20px" }}>
        <span style={tag(tool.accent)}>{tool.label.toUpperCase()}</span>
        <div style={{ marginTop: "16px" }}>
          {activeTool === "trivia" && <TriviaTool />}
          {activeTool === "wheel" && <WheelTool />}
          {activeTool === "crossover" && <CrossoverTool />}
          {activeTool === "timeline" && <TimelineTool />}
          {activeTool === "cast" && <CastTool />}
          {activeTool === "watchlist" && <WatchlistTool />}
          {activeTool === "poll" && <PollTool />}
          {activeTool === "history" && <HistoryTool />}
          {activeTool === "alignment" && <AlignmentTool />}
          {activeTool === "bracket" && <BracketTool />}
          {activeTool === "badges" && <BadgesTool />}
          {activeTool === "theories" && <TheoryVaultTool />}
          {activeTool === "villain" && <VillainSpotlightTool />}
          {activeTool === "villainquiz" && <VillainQuizTool />}
          {activeTool === "rewatch" && <RewatchTool />}
          {activeTool === "countdown" && <CountdownTool />}
          {activeTool === "riddler" && <RiddlerTool />}
          {activeTool === "recap" && <RecapTool />}
          {activeTool === "backup" && <BackupTool />}
          {activeTool === "livedata" && <LiveDataTool />}
          {activeTool === "journal" && <EpisodeJournalTool />}
        </div>
      </div>
    </main>
  );
}

function TriviaTool() {
  const [streak, setStreak] = useState(0);
  const [best, setBest] = useState(0);
  const [qIndex, setQIndex] = useState(0);
  const [picked, setPicked] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const burst = useBurst();

  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get("trivia-streak", false);
        if (res && res.value) {
          const data = JSON.parse(res.value);
          setStreak(data.streak || 0);
          setBest(data.best || 0);
        }
      } catch (e) {}
      finally { setLoaded(true); }
    })();
  }, []);

  const save = async (nextStreak, nextBest) => {
    try { await storage.set("trivia-streak", JSON.stringify({ streak: nextStreak, best: nextBest }), false); }
    catch (e) { console.error(e); }
  };

  const question = TRIVIA[qIndex];

  const choose = (idx) => {
    if (picked !== null) return;
    setPicked(idx);
    incrementCounter("trivia-answered");
    const correct = idx === question.answer;
    burst(correct ? "CORRECT!" : "OOPS!", correct ? "#FFC700" : "#B8B8B8");
    const nextStreak = correct ? streak + 1 : 0;
    const nextBest = Math.max(best, nextStreak);
    setStreak(nextStreak);
    setBest(nextBest);
    save(nextStreak, nextBest);
  };

  const next = () => {
    setPicked(null);
    setQIndex((qIndex + 1) % TRIVIA.length);
  };

  return (
    <div>
      <div style={{ display: "flex", gap: "16px", marginBottom: "16px" }}>
        <div className="mono" style={{ fontSize: "13px" }}><Flame size={14} style={{ verticalAlign: "-2px", color: "#E31E24" }} /> Streak: <strong>{loaded ? streak : "…"}</strong></div>
        <div className="mono" style={{ fontSize: "13px", color: "#14140f99" }}>Best: {loaded ? best : "…"}</div>
      </div>
      <p style={{ fontWeight: 800, fontSize: "16px", marginBottom: "14px" }}>{question.q}</p>
      <div style={{ display: "grid", gap: "8px" }}>
        {question.options.map((opt, idx) => {
          let bg = "#FAF9F5";
          if (picked !== null) {
            if (idx === question.answer) bg = "#FFC700";
            else if (idx === picked) bg = "#EC008C55";
          }
          return (
            <button key={idx} onClick={() => choose(idx)} className="mono" style={{ textAlign: "left", padding: "10px 12px", border: "2px solid #14140f", background: bg, cursor: picked === null ? "pointer" : "default", fontSize: "13px" }}>
              {opt}
            </button>
          );
        })}
      </div>
      {picked !== null && (
        <button onClick={next} className="mono" style={{ marginTop: "14px", padding: "8px 16px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>
          Next question →
        </button>
      )}
    </div>
  );
}

function WheelTool() {
  const { tmdbKey } = useTmdbKeyCtx();
  const [livePool, setLivePool] = useState(null);
  const [poolStatus, setPoolStatus] = useState("idle");
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState(null);
  const [resultPoster, setResultPoster] = useState(null);
  const burst = useBurst();

  useEffect(() => {
    let cancelled = false;
    if (!tmdbKey) { setLivePool(null); setPoolStatus("idle"); return; }
    (async () => {
      setPoolStatus("loading");
      try {
        const dayIndex = getDayIndex();
        const cacheRes = await storage.get("wheel-pool-cache", false).catch(() => null);
        if (cacheRes && cacheRes.value) {
          const cached = JSON.parse(cacheRes.value);
          if (cached.dayIndex === dayIndex && cached.shows && cached.shows.length) {
            if (!cancelled) { setLivePool(cached.shows); setPoolStatus("success"); }
            return;
          }
        }
        const results = await discoverByGenre(tmdbKey, "16", 1);
        const pool = results.filter((r) => r.name).slice(0, 12).map((r) => ({ name: r.name, poster_path: r.poster_path }));
        if (pool.length < 4) throw new Error("Not enough results");
        if (!cancelled) { setLivePool(pool); setPoolStatus("success"); }
        await storage.set("wheel-pool-cache", JSON.stringify({ dayIndex, shows: pool }), false).catch(() => {});
      } catch (e) {
        if (!cancelled) { setLivePool(null); setPoolStatus("error"); }
      }
    })();
    return () => { cancelled = true; };
  }, [tmdbKey]);

  const isLive = !!(livePool && livePool.length);
  const activePool = isLive ? livePool : WHEEL_SHOWS.map((name) => ({ name, poster_path: null }));
  const n = activePool.length;
  const sliceDeg = 360 / n;

  const spin = () => {
    if (spinning) return;
    setSpinning(true);
    setResult(null);
    setResultPoster(null);
    incrementCounter("wheel-spins");
    const chosen = Math.floor(Math.random() * n);
    const spins = 4;
    const targetDeg = 360 * spins + (360 - chosen * sliceDeg - sliceDeg / 2);
    setRotation((prev) => prev + targetDeg);
    setTimeout(() => {
      setResult(activePool[chosen].name);
      setResultPoster(activePool[chosen].poster_path);
      setSpinning(false);
      burst("SPIN!", "#00AEEF");
    }, 3200);
  };

  const wheelAccentKeys = ["cyan", "magenta", "yellow", "red"];
  const gradientStops = activePool.map((_, i) => `${ACCENTS[wheelAccentKeys[i % wheelAccentKeys.length]]} ${i * sliceDeg}deg ${(i + 1) * sliceDeg}deg`).join(", ");

  return (
    <div style={{ textAlign: "center" }}>
      {tmdbKey && (
        <p className="mono" style={{ fontSize: "10px", color: "#14140f77", marginBottom: "10px" }}>
          {poolStatus === "loading" ? "Loading real shows…" : isLive ? "Spinning real, currently popular animated shows" : "Using the sample list — live pool unavailable right now"}
        </p>
      )}
      <div style={{ position: "relative", width: "220px", height: "220px", margin: "0 auto 20px" }}>
        <div style={{ position: "absolute", top: "-10px", left: "50%", transform: "translateX(-50%)", width: 0, height: 0, borderLeft: "10px solid transparent", borderRight: "10px solid transparent", borderTop: "16px solid #14140f", zIndex: 2 }} />
        <div style={{
          width: "220px", height: "220px", borderRadius: "50%", border: "4px solid #14140f",
          background: `conic-gradient(${gradientStops})`,
          transform: `rotate(${rotation}deg)`, transition: spinning ? "transform 3.2s cubic-bezier(0.15, 0.7, 0.2, 1)" : "none",
        }} />
      </div>
      <button onClick={spin} disabled={spinning} className="mono" style={{ padding: "10px 20px", border: "2px solid #14140f", background: spinning ? "#EFEEE9" : "#14140f", color: spinning ? "#14140f" : "#FAF9F5", fontWeight: 700, cursor: spinning ? "default" : "pointer" }}>
        {spinning ? "Spinning…" : "Spin the wheel"}
      </button>
      {result && (
        <div style={{ marginTop: "16px", display: "flex", flexDirection: "column", alignItems: "center", gap: "8px" }}>
          {resultPoster && <img src={posterUrl(resultPoster, "w154")} alt={result} style={{ width: "80px", height: "auto", border: "2px solid #14140f" }} />}
          <p style={{ fontWeight: 800, fontSize: "18px" }}>Tonight's pick: {result} 🎬</p>
        </div>
      )}
    </div>
  );
}

function CrossoverTool() {
  const dayIndex = getDayIndex();
  const N = CROSSOVER_CHARACTERS.length;
  const todayIdxA = dayIndex % N;
  const todayOffset = 1 + (dayIndex % (N - 1));
  const todayIdxB = (todayIdxA + todayOffset) % N;
  const todayTemplateIdx = dayIndex % CROSSOVER_TEMPLATES.length;

  const [pair, setPair] = useState([CROSSOVER_CHARACTERS[todayIdxA], CROSSOVER_CHARACTERS[todayIdxB]]);
  const [templateIdx, setTemplateIdx] = useState(todayTemplateIdx);
  const [isToday, setIsToday] = useState(true);

  const shuffle = () => {
    incrementCounter("crossover-count");
    let a = CROSSOVER_CHARACTERS[Math.floor(Math.random() * N)];
    let b = CROSSOVER_CHARACTERS[Math.floor(Math.random() * N)];
    while (b === a) b = CROSSOVER_CHARACTERS[Math.floor(Math.random() * N)];
    setPair([a, b]);
    setTemplateIdx(Math.floor(Math.random() * CROSSOVER_TEMPLATES.length));
    setIsToday(false);
  };

  const text = CROSSOVER_TEMPLATES[templateIdx].replace("{A}", pair[0]).replace("{B}", pair[1]);

  return (
    <div>
      <p style={{ fontSize: "14px", color: "#14140f99", marginBottom: "16px" }}>A new crossover every day — tap shuffle for a random bonus one.</p>
      <div style={{ padding: "14px", border: "2px solid #14140f", background: isToday ? "#FFC70022" : "#FAF9F5", marginBottom: "14px" }}>
        <p className="mono" style={{ fontSize: "11px", fontWeight: 700, color: "#14140f99", marginBottom: "6px" }}>
          {isToday ? "TODAY'S CROSSOVER" : "SHUFFLED PICK"}
        </p>
        <p className="mono" style={{ fontSize: "12px", color: "#14140f99", marginBottom: "6px" }}>{pair[0]} × {pair[1]}</p>
        <p style={{ fontSize: "15px", fontWeight: 600, lineHeight: 1.4 }}>{text}</p>
      </div>
      <button onClick={shuffle} className="mono" style={{ padding: "10px 20px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>
        Shuffle a random one
      </button>
    </div>
  );
}

function TimelineTool() {
  return (
    <div>
      <p style={{ fontSize: "14px", color: "#14140f99", marginBottom: "16px" }}>See which shows share a premiere year — or scan across the decades.</p>
      <div style={{ borderLeft: "3px solid #14140f", paddingLeft: "16px" }}>
        {TIMELINE.map((t, i) => (
          <div key={i} style={{ marginBottom: "16px", position: "relative" }}>
            <div style={{ position: "absolute", left: "-22px", top: "3px", width: "10px", height: "10px", borderRadius: "50%", background: "#14140f" }} />
            <span className="mono" style={{ fontSize: "12px", fontWeight: 700, color: "#14140f" }}>{t.year}</span>
            <p style={{ fontSize: "14px", marginTop: "2px" }}>{t.show}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function CastTool() {
  const { tmdbKey } = useTmdbKeyCtx();
  const dayIndex = getDayIndex();
  const [show, setShow] = useState(CAST_SPOTLIGHT_SHOWS[dayIndex % CAST_SPOTLIGHT_SHOWS.length]);
  const [cast, setCast] = useState([]);
  const [status, setStatus] = useState("idle");
  const [factIdx, setFactIdx] = useState(0);

  useEffect(() => {
    let cancelled = false;
    if (!tmdbKey) { setStatus("idle"); return; }
    (async () => {
      setStatus("loading");
      try {
        const cacheKey = `cast-cache-${show}`;
        const cacheRes = await storage.get(cacheKey, false).catch(() => null);
        if (cacheRes && cacheRes.value) {
          const cached = JSON.parse(cacheRes.value);
          if (!cancelled) { setCast(cached); setStatus("success"); }
          return;
        }
        const results = await searchTV(tmdbKey, show);
        if (!results || !results.length) throw new Error("Show not found on TMDb");
        const tvId = results[0].id;
        const credits = await getCredits(tmdbKey, tvId);
        const top = credits.slice(0, 3).map((c) => ({ name: c.name, character: c.character, profile_path: c.profile_path }));
        if (!cancelled) { setCast(top); setStatus("success"); }
        await storage.set(cacheKey, JSON.stringify(top), false).catch(() => {});
      } catch (e) {
        if (!cancelled) setStatus("error");
      }
    })();
    return () => { cancelled = true; };
  }, [tmdbKey, show]);

  const shuffleShow = () => {
    let next = show;
    while (next === show && CAST_SPOTLIGHT_SHOWS.length > 1) {
      next = CAST_SPOTLIGHT_SHOWS[Math.floor(Math.random() * CAST_SPOTLIGHT_SHOWS.length)];
    }
    setShow(next);
  };

  if (!tmdbKey) {
    const fact = CAST_FACTS[factIdx];
    return (
      <div>
        <p className="mono" style={{ fontSize: "10px", color: "#14140f77", marginBottom: "12px" }}>
          Connect a TMDb key in Live Data (Experimental) for real cast lookups — showing curated facts for now.
        </p>
        <p className="mono" style={{ fontSize: "12px", color: "#14140f99", marginBottom: "6px" }}>{fact.show}</p>
        <p style={{ fontSize: "16px", fontWeight: 600, lineHeight: 1.4, marginBottom: "18px" }}>{fact.fact}</p>
        <button onClick={() => setFactIdx((factIdx + 1) % CAST_FACTS.length)} className="mono" style={{ padding: "8px 16px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>
          Next fact →
        </button>
      </div>
    );
  }

  return (
    <div>
      <p className="mono" style={{ fontSize: "11px", color: "#14140f99", marginBottom: "4px" }}>TODAY'S SHOW</p>
      <p style={{ fontWeight: 800, fontSize: "18px", marginBottom: "14px" }}>{show}</p>

      {status === "loading" && <p className="mono" style={{ fontSize: "13px", color: "#14140f99" }}>Pulling real cast info…</p>}
      {status === "error" && <p className="mono" style={{ fontSize: "13px", color: "#E31E24" }}>Couldn't find cast data for this one — try shuffling.</p>}
      {status === "success" && (
        <div style={{ display: "grid", gap: "10px", marginBottom: "16px" }}>
          {cast.map((c, i) => (
            <div key={i} style={{ display: "flex", gap: "10px", alignItems: "center", padding: "10px", border: "2px solid #14140f", background: "#FAF9F5" }}>
              {c.profile_path ? (
                <img src={posterUrl(c.profile_path, "w92")} alt={c.name} style={{ width: "44px", height: "44px", borderRadius: "50%", objectFit: "cover", border: "2px solid #14140f", flexShrink: 0 }} />
              ) : (
                <div style={{ width: "44px", height: "44px", borderRadius: "50%", background: "#EFEEE9", border: "2px solid #14140f", flexShrink: 0 }} />
              )}
              <div>
                <p style={{ fontWeight: 700, fontSize: "14px" }}>{c.name}</p>
                <p className="mono" style={{ fontSize: "11px", color: "#14140f99" }}>as {c.character || "—"}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      <button onClick={shuffleShow} className="mono" style={{ padding: "8px 16px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>
        Shuffle another show →
      </button>
    </div>
  );
}

function MoodTool() {
  const [picked, setPicked] = useState(null);
  return (
    <div>
      <p style={{ fontSize: "14px", color: "#14140f99", marginBottom: "14px" }}>What's the mood tonight?</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "18px" }}>
        {MOODS.map((m) => (
          <button key={m.mood} onClick={() => setPicked(m)} className="mono" style={{ padding: "8px 14px", border: "2px solid #14140f", background: picked?.mood === m.mood ? "#14140f" : "#FAF9F5", color: picked?.mood === m.mood ? "#FAF9F5" : "#14140f", fontWeight: 700, cursor: "pointer", fontSize: "13px" }}>
            {m.emoji} {m.mood}
          </button>
        ))}
      </div>
      {picked && (
        <div style={{ padding: "14px", border: "2px dashed #14140f55" }}>
          <p style={{ fontWeight: 800, fontSize: "17px", marginBottom: "6px" }}>{picked.show}</p>
          <p style={{ fontSize: "14px", color: "#14140fcc" }}>{picked.reason}</p>
        </div>
      )}
    </div>
  );
}

function WatchlistTool() {
  const [list, setList] = useState([]);
  const [selectValue, setSelectValue] = useState(WATCHLIST_OPTIONS[0]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get("watchlist", false);
        if (res && res.value) setList(JSON.parse(res.value));
      } catch (e) {}
      finally { setLoaded(true); }
    })();
  }, []);

  const save = async (next) => {
    setList(next);
    try { await storage.set("watchlist", JSON.stringify(next), false); }
    catch (e) { console.error(e); }
  };

  const add = () => {
    if (list.some((i) => i.show === selectValue)) return;
    save([...list, { show: selectValue, status: "watching" }]);
  };

  const toggleStatus = (show) => {
    save(list.map((i) => i.show === show ? { ...i, status: i.status === "watching" ? "completed" : "watching" } : i));
  };

  const remove = (show) => save(list.filter((i) => i.show !== show));

  return (
    <div>
      <div style={{ display: "flex", gap: "8px", marginBottom: "18px", flexWrap: "wrap" }}>
        <select value={selectValue} onChange={(e) => setSelectValue(e.target.value)} className="mono" style={{ padding: "8px", border: "2px solid #14140f", background: "#FAF9F5", fontSize: "13px", flex: 1, minWidth: "160px" }}>
          {WATCHLIST_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
        <button onClick={add} className="mono" style={{ padding: "8px 14px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: "4px" }}>
          <Plus size={14} /> Add
        </button>
      </div>
      {loaded && list.length === 0 && <p className="mono" style={{ fontSize: "13px", color: "#14140f99" }}>Nothing on your list yet — add a show above.</p>}
      <div style={{ display: "grid", gap: "8px" }}>
        {list.map((item) => (
          <div key={item.show} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 12px", border: "2px solid #14140f", background: "#FAF9F5" }}>
            <div>
              <p style={{ fontWeight: 700, fontSize: "14px" }}>{item.show}</p>
              <p className="mono" style={{ fontSize: "11px", color: item.status === "completed" ? "#00AEEF" : "#14140f99" }}>{item.status === "completed" ? "✓ Completed" : "Watching"}</p>
            </div>
            <div style={{ display: "flex", gap: "8px" }}>
              <button onClick={() => toggleStatus(item.show)} style={{ background: "none", border: "none", cursor: "pointer" }} aria-label="Toggle status"><Check size={18} color={item.status === "completed" ? "#00AEEF" : "#14140f55"} /></button>
              <button onClick={() => remove(item.show)} style={{ background: "none", border: "none", cursor: "pointer" }} aria-label="Remove"><Trash2 size={18} color="#E31E24" /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function PollTool() {
  const [vote, setVote] = useState(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get("poll-vote", false);
        if (res && res.value) setVote(res.value);
      } catch (e) {}
      finally { setLoaded(true); }
    })();
  }, []);

  const castVote = async (id) => {
    setVote(id);
    try { await storage.set("poll-vote", id, false); }
    catch (e) { console.error(e); }
  };

  const totals = POLL_OPTIONS.map((o) => o.base + (vote === o.id ? 1 : 0));
  const sum = totals.reduce((a, b) => a + b, 0);

  return (
    <div>
      <p style={{ fontWeight: 800, fontSize: "16px", marginBottom: "16px" }}>{POLL_QUESTION}</p>
      <div style={{ display: "grid", gap: "10px" }}>
        {POLL_OPTIONS.map((o, i) => {
          const pct = Math.round((totals[i] / sum) * 100);
          return (
            <div key={o.id}>
              <button onClick={() => castVote(o.id)} disabled={vote !== null} className="mono" style={{ width: "100%", textAlign: "left", padding: "8px 12px", border: "2px solid #14140f", background: vote === o.id ? "#FFC700" : "#FAF9F5", cursor: vote === null ? "pointer" : "default", fontSize: "13px", marginBottom: "4px" }}>
                {o.label} {vote !== null && <span style={{ float: "right" }}>{pct}%</span>}
              </button>
              {vote !== null && (
                <div style={{ background: "#EFEEE9", border: "1px solid #14140f33", height: "8px" }}>
                  <div style={{ width: `${pct}%`, height: "100%", background: "#14140f" }} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      {vote !== null && <p className="mono" style={{ fontSize: "11px", color: "#14140f99", marginTop: "12px" }}>Thanks for voting — your pick is saved.</p>}
    </div>
  );
}

function HistoryTool() {
  const today = new Date();
  const todayMatches = HISTORY_EVENTS.filter((e) => e.month === today.getMonth() + 1 && e.day === today.getDate());
  const dayIndex = getDayIndex();
  const featured = HISTORY_EVENTS[dayIndex % HISTORY_EVENTS.length];
  const sorted = [...HISTORY_EVENTS].sort((a, b) => a.month - b.month || a.day - b.day);
  const monthName = (m) => new Date(2000, m - 1, 1).toLocaleString("en-US", { month: "short" });

  return (
    <div>
      {todayMatches.length > 0 ? (
        <div style={{ marginBottom: "20px", padding: "14px", border: "2px solid #14140f", background: "#FFC700" }}>
          <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "6px" }}>🎉 TRUE ANNIVERSARY — TODAY IN HISTORY</p>
          {todayMatches.map((e, i) => (
            <p key={i} style={{ fontSize: "14px", marginBottom: "4px" }}><strong>{e.show}</strong> ({e.year}): {e.event}</p>
          ))}
        </div>
      ) : (
        <div style={{ marginBottom: "20px", padding: "14px", border: "2px solid #14140f", background: "#00AEEF22" }}>
          <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "6px" }}>FEATURED TODAY</p>
          <p style={{ fontSize: "14px", marginBottom: "4px" }}><strong>{featured.show}</strong> ({featured.year}): {featured.event}</p>
          <p className="mono" style={{ fontSize: "10px", color: "#14140f77", marginTop: "6px" }}>
            Not the real calendar date for this one — rotates daily through the timeline below. Real anniversaries get the gold banner instead.
          </p>
        </div>
      )}
      <div style={{ display: "grid", gap: "10px" }}>
        {sorted.map((e, i) => (
          <div key={i} style={{ display: "flex", gap: "10px", alignItems: "baseline" }}>
            <span className="mono" style={{ fontSize: "11px", color: "#14140f99", minWidth: "54px" }}>{monthName(e.month)} {e.day}</span>
            <p style={{ fontSize: "13px" }}><strong>{e.show}</strong> ({e.year}) — {e.event}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function AlignmentTool() {
  const [answers, setAnswers] = useState([]);
  const [result, setResult] = useState(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get("alignment-result", false);
        if (res && res.value) setResult(res.value);
      } catch (e) {}
      finally { setLoaded(true); }
    })();
  }, []);

  const choose = async (opt) => {
    const nextAnswers = [...answers, opt];
    if (nextAnswers.length === ALIGNMENT_QUESTIONS.length) {
      const law = nextAnswers.reduce((s, a) => s + a.law, 0);
      const good = nextAnswers.reduce((s, a) => s + a.good, 0);
      const lawLabel = law > 0 ? "Lawful" : law < 0 ? "Chaotic" : "Neutral";
      const goodLabel = good > 0 ? "Good" : good < 0 ? "Evil" : "Neutral";
      const key = lawLabel === "Neutral" && goodLabel === "Neutral" ? "True Neutral" : `${lawLabel} ${goodLabel}`;
      setResult(key);
      try { await storage.set("alignment-result", key, false); } catch (e) { console.error(e); }
    } else {
      setAnswers(nextAnswers);
    }
  };

  const retake = async () => {
    setAnswers([]);
    setResult(null);
    try { await storage.delete("alignment-result", false); } catch (e) {}
  };

  if (!loaded) return <p className="mono" style={{ fontSize: "13px", color: "#14140f99" }}>Loading…</p>;

  if (result) {
    const match = ALIGNMENT_CHARACTERS[result] || { char: "???", show: "" };
    return (
      <div style={{ textAlign: "center" }}>
        <p className="mono" style={{ fontSize: "12px", color: "#14140f99", marginBottom: "8px" }}>YOUR ALIGNMENT</p>
        <p style={{ fontWeight: 800, fontSize: "22px", marginBottom: "10px" }}>{result}</p>
        <p style={{ fontSize: "14px", marginBottom: "18px" }}>You match <strong>{match.char}</strong> ({match.show})</p>
        <button onClick={retake} className="mono" style={{ padding: "8px 16px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>Retake quiz</button>
      </div>
    );
  }

  const q = ALIGNMENT_QUESTIONS[answers.length];
  return (
    <div>
      <p className="mono" style={{ fontSize: "11px", color: "#14140f99", marginBottom: "10px" }}>Question {answers.length + 1} of {ALIGNMENT_QUESTIONS.length}</p>
      <p style={{ fontWeight: 800, fontSize: "16px", marginBottom: "14px" }}>{q.q}</p>
      <div style={{ display: "grid", gap: "8px" }}>
        {q.options.map((opt, i) => (
          <button key={i} onClick={() => choose(opt)} className="mono" style={{ textAlign: "left", padding: "10px 12px", border: "2px solid #14140f", background: "#FAF9F5", cursor: "pointer", fontSize: "13px" }}>
            {opt.text}
          </button>
        ))}
      </div>
    </div>
  );
}

function VillainQuizTool() {
  const [answers, setAnswers] = useState([]);
  const [result, setResult] = useState(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get("villain-quiz-result", false);
        if (res && res.value) setResult(res.value);
      } catch (e) {}
      finally { setLoaded(true); }
    })();
  }, []);

  const choose = async (type) => {
    const nextAnswers = [...answers, type];
    if (nextAnswers.length === VILLAIN_QUIZ.length) {
      const counts = {};
      nextAnswers.forEach((t) => { counts[t] = (counts[t] || 0) + 1; });
      const winner = Object.keys(counts).reduce((a, b) => (counts[b] > counts[a] ? b : a));
      setResult(winner);
      try { await storage.set("villain-quiz-result", winner, false); } catch (e) { console.error(e); }
    } else {
      setAnswers(nextAnswers);
    }
  };

  const retake = async () => {
    setAnswers([]);
    setResult(null);
    try { await storage.delete("villain-quiz-result", false); } catch (e) {}
  };

  if (!loaded) return <p className="mono" style={{ fontSize: "13px", color: "#14140f99" }}>Loading…</p>;

  if (result) {
    const match = VILLAIN_MATCH[result];
    return (
      <div style={{ textAlign: "center" }}>
        <p className="mono" style={{ fontSize: "12px", color: "#14140f99", marginBottom: "8px" }}>YOU'D BE A {result.toUpperCase()}</p>
        <p style={{ fontWeight: 800, fontSize: "22px", marginBottom: "6px" }}>{match.name}</p>
        <p className="mono" style={{ fontSize: "12px", color: "#14140f99", marginBottom: "12px" }}>{match.show}</p>
        <p style={{ fontSize: "14px", marginBottom: "18px" }}>{match.blurb}</p>
        <button onClick={retake} className="mono" style={{ padding: "8px 16px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>Retake quiz</button>
      </div>
    );
  }

  const q = VILLAIN_QUIZ[answers.length];
  return (
    <div>
      <p className="mono" style={{ fontSize: "11px", color: "#14140f99", marginBottom: "10px" }}>Question {answers.length + 1} of {VILLAIN_QUIZ.length}</p>
      <p style={{ fontWeight: 800, fontSize: "16px", marginBottom: "14px" }}>{q.q}</p>
      <div style={{ display: "grid", gap: "8px" }}>
        {q.options.map((opt, i) => (
          <button key={i} onClick={() => choose(opt.type)} className="mono" style={{ textAlign: "left", padding: "10px 12px", border: "2px solid #14140f", background: "#FAF9F5", cursor: "pointer", fontSize: "13px" }}>
            {opt.text}
          </button>
        ))}
      </div>
    </div>
  );
}

function BracketTool() {
  const { tmdbKey } = useTmdbKeyCtx();
  const [phase, setPhase] = useState("setup");
  const [category, setCategory] = useState("cartoons");
  const [size, setSize] = useState(8);
  const [contestants, setContestants] = useState([]);
  const [picks, setPicks] = useState({});
  const [champion, setChampion] = useState(null);
  const [lastChampion, setLastChampion] = useState(null);
  const [liveContestants, setLiveContestants] = useState(null);
  const [liveStatus, setLiveStatus] = useState("idle");
  const [votingIndex, setVotingIndex] = useState(null);
  const [tally, setTally] = useState({ a: 0, b: 0 });
  const burst = useBurst();

  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get(`bracket-champion-${category}`, false);
        setLastChampion(res && res.value ? res.value : null);
      } catch (e) { setLastChampion(null); }
    })();
    if (category === "live" && liveContestants === null) loadLiveContestants();
  }, [category]);

  const loadLiveContestants = async () => {
    if (!tmdbKey) { setLiveStatus("nokey"); return; }
    setLiveStatus("loading");
    try {
      const dayIndex = getDayIndex();
      const cacheRes = await storage.get("bracket-live-cache", false).catch(() => null);
      if (cacheRes && cacheRes.value) {
        const cached = JSON.parse(cacheRes.value);
        if (cached.dayIndex === dayIndex && cached.shows && cached.shows.length >= 8) {
          setLiveContestants(cached.shows);
          setLiveStatus("success");
          return;
        }
      }
      const results = await discoverByGenre(tmdbKey, "16", 1);
      const names = results.filter((r) => r.name).slice(0, 16).map((r) => r.name);
      if (names.length < 8) throw new Error("Not enough live results");
      setLiveContestants(names);
      setLiveStatus("success");
      await storage.set("bracket-live-cache", JSON.stringify({ dayIndex, shows: names }), false).catch(() => {});
    } catch (e) {
      setLiveStatus("error");
    }
  };

  const pool = getCategoryPool(category, liveContestants);
  const availableSizes = [8, 16, 32].filter((s) => s <= pool.length);

  const startBracket = () => {
    const shuffled = shuffleArray(pool).slice(0, size);
    setContestants(shuffled);
    setPicks({});
    setChampion(null);
    setVotingIndex(null);
    setPhase("playing");
  };

  const pairs = [];
  for (let i = 0; i < contestants.length; i += 2) pairs.push([contestants[i], contestants[i + 1]]);

  const commitPick = async (pairIndex, show) => {
    const nextPicks = { ...picks, [pairIndex]: show };
    if (Object.keys(nextPicks).length === pairs.length) {
      const nextContestants = pairs.map((_, i) => nextPicks[i]);
      if (nextContestants.length === 1) {
        setChampion(nextContestants[0]);
        setPhase("done");
        burst("CHAMPION!", "#FFC700");
        try { await storage.set(`bracket-champion-${category}`, nextContestants[0], false); } catch (e) { console.error(e); }
      } else {
        setContestants(nextContestants);
        setPicks({});
      }
    } else {
      setPicks(nextPicks);
    }
  };

  const startVote = (pairIndex, show) => {
    if (votingIndex !== null || picks[pairIndex]) return;
    setVotingIndex(pairIndex);
    let a = 0, b = 0;
    const interval = setInterval(() => {
      if (Math.random() < 0.62) a += Math.ceil(Math.random() * 9); else b += Math.ceil(Math.random() * 7);
      setTally({ a, b });
    }, 90);
    setTimeout(() => {
      clearInterval(interval);
      const finalA = Math.max(a, b + Math.ceil(Math.random() * 5) + 1);
      setTally({ a: finalA, b });
      setTimeout(() => {
        setVotingIndex(null);
        setTally({ a: 0, b: 0 });
        commitPick(pairIndex, show);
      }, 450);
    }, 750);
  };

  const backToSetup = () => {
    setPhase("setup");
    setVotingIndex(null);
  };

  if (phase === "setup") {
    return (
      <div>
        <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "8px" }}>CATEGORY</p>
        <div style={{ display: "flex", gap: "8px", marginBottom: "18px", flexWrap: "wrap" }}>
          {BRACKET_CATEGORIES.map((c) => (
            <button key={c.id} onClick={() => { setCategory(c.id); setSize(8); }} className="mono" style={{ padding: "6px 12px", border: "2px solid #14140f", background: category === c.id ? "#14140f" : "#FAF9F5", color: category === c.id ? "#FAF9F5" : "#14140f", fontSize: "12px", fontWeight: 700, cursor: "pointer" }}>
              {c.label}
            </button>
          ))}
        </div>

        {category === "live" && liveStatus === "nokey" && (
          <p className="mono" style={{ fontSize: "13px", color: "#14140f99", marginBottom: "16px" }}>Connect a TMDb key in Live Data (Experimental) to bracket real, currently popular shows.</p>
        )}
        {category === "live" && liveStatus === "loading" && (
          <p className="mono" style={{ fontSize: "13px", color: "#14140f99", marginBottom: "16px" }}>Pulling real contestants…</p>
        )}
        {category === "live" && liveStatus === "error" && (
          <p className="mono" style={{ fontSize: "13px", color: "#E31E24", marginBottom: "16px" }}>Couldn't load live contestants right now.</p>
        )}

        {pool.length >= 8 && (
          <>
            <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "8px" }}>BRACKET SIZE</p>
            <div style={{ display: "flex", gap: "8px", marginBottom: "18px" }}>
              {[8, 16, 32].map((s) => {
                const available = availableSizes.includes(s);
                return (
                  <button key={s} onClick={() => available && setSize(s)} disabled={!available} className="mono" style={{ padding: "8px 16px", border: "2px solid #14140f", background: size === s ? "#FFC700" : "#FAF9F5", color: "#14140f", fontSize: "13px", fontWeight: 700, cursor: available ? "pointer" : "default", opacity: available ? 1 : 0.35 }}>
                    {s}
                  </button>
                );
              })}
            </div>

            {lastChampion && <p className="mono" style={{ fontSize: "11px", color: "#14140f99", marginBottom: "14px" }}>Last champion here: 🏆 {lastChampion}</p>}

            <button onClick={startBracket} className="mono" style={{ padding: "10px 20px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>
              Start Bracket →
            </button>
          </>
        )}
      </div>
    );
  }

  if (phase === "done") {
    return (
      <div style={{ textAlign: "center" }}>
        <p className="mono" style={{ fontSize: "12px", color: "#14140f99", marginBottom: "8px" }}>CHAMPION</p>
        <Crown size={36} color="#FFC700" style={{ marginBottom: "6px" }} />
        <p style={{ fontWeight: 800, fontSize: "24px", marginBottom: "18px" }}>{champion}</p>
        <div style={{ display: "flex", gap: "8px", justifyContent: "center" }}>
          <button onClick={startBracket} className="mono" style={{ padding: "8px 16px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>Run it back</button>
          <button onClick={backToSetup} className="mono" style={{ padding: "8px 16px", border: "2px solid #14140f", background: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>Change category</button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
        <p className="mono" style={{ fontSize: "12px", color: "#14140f99" }}>{contestants.length} left</p>
        <button onClick={backToSetup} className="mono" style={{ fontSize: "11px", padding: "5px 10px", border: "2px solid #14140f", background: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>⟲ Change category</button>
      </div>
      <div style={{ display: "grid", gap: "10px" }}>
        {pairs.map((pair, i) => {
          const decided = picks[i];
          if (votingIndex === i) {
            const total = tally.a + tally.b || 1;
            return (
              <div key={i} style={{ border: "2px solid #14140f", padding: "10px", background: "#FFC70022" }}>
                <p className="mono" style={{ fontSize: "10px", color: "#14140f99", marginBottom: "8px" }}>counting votes…</p>
                {[{ show: pair[0], val: tally.a }, { show: pair[1], val: tally.b }].map((row, ri) => (
                  <div key={ri} style={{ marginBottom: "6px" }}>
                    <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "3px" }}>{row.show}</p>
                    <div style={{ height: "12px", border: "2px solid #14140f", background: "#FAF9F5" }}>
                      <div style={{ height: "100%", width: `${Math.max((row.val / total) * 100, 3)}%`, background: ri === 0 ? "#00AEEF" : "#EC008C", transition: "width 0.09s linear" }} />
                    </div>
                  </div>
                ))}
              </div>
            );
          }
          return (
            <div key={i} style={{ display: "flex", gap: "8px" }}>
              {pair.map((show) => (
                <button key={show} onClick={() => startVote(i, show)} disabled={!!decided} className="mono" style={{ flex: 1, padding: "10px", border: "2px solid #14140f", background: decided === show ? "#FFC700" : "#FAF9F5", cursor: decided ? "default" : "pointer", fontSize: "12px", opacity: decided && decided !== show ? 0.4 : 1 }}>
                  {show}
                </button>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BadgesTool() {
  const [stats, setStats] = useState(null);
  const burst = useBurst();

  useEffect(() => {
    (async () => {
      const s = await readAllStats();
      setStats(s);
      const unlockedCount = BADGES.filter((b) => b.check(s)).length;
      try {
        const seenRes = await storage.get("badges-seen-count", false);
        const seen = seenRes && seenRes.value ? Number(seenRes.value) : 0;
        if (unlockedCount > seen) {
          burst("NEW BADGE!", "#FFC700", "ink");
          await storage.set("badges-seen-count", String(unlockedCount), false);
        }
      } catch (e) {}
    })();
  }, []);

  if (!stats) return <p className="mono" style={{ fontSize: "13px", color: "#14140f99" }}>Loading badges…</p>;

  const unlocked = BADGES.filter((b) => b.check(stats)).length;

  return (
    <div>
      <p className="mono" style={{ fontSize: "13px", marginBottom: "16px" }}>{unlocked} / {BADGES.length} pinned to the case</p>
      <div
        style={{
          border: "3px solid #14140f", padding: "18px",
          backgroundImage: "repeating-linear-gradient(135deg, #14140f0a 0px, #14140f0a 2px, transparent 2px, transparent 14px)",
          backgroundColor: "#E8E2CE",
        }}
      >
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: "16px" }}>
          {BADGES.map((b, i) => {
            const on = b.check(stats);
            const rotate = i % 3 === 0 ? "-3deg" : i % 3 === 1 ? "2deg" : "-1.5deg";
            return (
              <div
                key={b.id}
                style={{
                  position: "relative", padding: "14px 12px 12px", border: "2px solid #14140f",
                  background: on ? "#FAF9F5" : "#D8D4C4", opacity: on ? 1 : 0.55,
                  boxShadow: "3px 3px 0 #14140f", transform: `rotate(${rotate})`,
                }}
              >
                <div style={{ position: "absolute", top: "-8px", left: "50%", transform: "translateX(-50%)", width: "12px", height: "12px", borderRadius: "50%", background: on ? "#E31E24" : "#8a8a8a", border: "2px solid #14140f", boxShadow: "1px 1px 2px rgba(0,0,0,0.4)" }} />
                <p style={{ fontWeight: 800, fontSize: "13px", marginBottom: "4px" }}>{on ? "🏅" : "🔒"} {b.label}</p>
                <p style={{ fontSize: "11px", color: "#14140f99" }}>{b.desc}</p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function EpisodeJournalTool() {
  const [entries, setEntries] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [showInput, setShowInput] = useState("");
  const [episodeInput, setEpisodeInput] = useState("");
  const [thoughtInput, setThoughtInput] = useState("");
  const [shareStatus, setShareStatus] = useState({});

  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get("episode-journal", false);
        if (res && res.value) setEntries(JSON.parse(res.value));
      } catch (e) {}
      finally { setLoaded(true); }
    })();
  }, []);

  const save = async (next) => {
    setEntries(next);
    try { await storage.set("episode-journal", JSON.stringify(next), false); } catch (e) { console.error(e); }
  };

  const add = () => {
    if (!showInput.trim() || !thoughtInput.trim()) return;
    const entry = {
      id: Date.now(),
      show: showInput.trim(),
      episode: episodeInput.trim(),
      thought: thoughtInput.trim(),
      date: dateKey(new Date()),
    };
    save([entry, ...entries]);
    setShowInput(""); setEpisodeInput(""); setThoughtInput("");
  };

  const remove = (id) => save(entries.filter((e) => e.id !== id));

  const shareEntry = async (entry) => {
    setShareStatus((s) => ({ ...s, [entry.id]: "working" }));
    try {
      const canvas = await drawJournalShareImage(entry);
      const result = await shareOrDownloadImage(canvas, `journal-${entry.id}.png`, `My thoughts on ${entry.show}`);
      setShareStatus((s) => ({ ...s, [entry.id]: result === "cancelled" ? "idle" : "done" }));
      if (result !== "cancelled") setTimeout(() => setShareStatus((s) => ({ ...s, [entry.id]: "idle" })), 2200);
    } catch (e) {
      console.error(e);
      setShareStatus((s) => ({ ...s, [entry.id]: "idle" }));
    }
  };

  return (
    <div>
      <p style={{ fontSize: "14px", color: "#14140f99", marginBottom: "16px", lineHeight: 1.4 }}>
        Somewhere to jot down what you actually thought of a specific episode — and turn it into something shareable.
      </p>
      <div style={{ display: "grid", gap: "8px", marginBottom: "22px" }}>
        <input value={showInput} onChange={(e) => setShowInput(e.target.value)} placeholder="Show name" className="mono" style={{ padding: "9px", border: "2px solid #14140f", fontSize: "13px" }} />
        <input value={episodeInput} onChange={(e) => setEpisodeInput(e.target.value)} placeholder="Episode (e.g. S2E14 — optional)" className="mono" style={{ padding: "9px", border: "2px solid #14140f", fontSize: "13px" }} />
        <textarea value={thoughtInput} onChange={(e) => setThoughtInput(e.target.value)} placeholder="What did you think?" className="mono" style={{ padding: "9px", border: "2px solid #14140f", fontSize: "13px", minHeight: "70px", boxSizing: "border-box" }} />
        <button onClick={add} className="mono" style={{ padding: "9px 16px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>
          Save entry
        </button>
      </div>

      {loaded && entries.length === 0 && <p className="mono" style={{ fontSize: "13px", color: "#14140f99" }}>No entries yet — write your first one above.</p>}

      <div style={{ display: "grid", gap: "12px" }}>
        {entries.map((entry) => {
          const status = shareStatus[entry.id] || "idle";
          return (
            <div key={entry.id} className="panel" style={{ ...panelStyle, padding: "14px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "6px" }}>
                <div>
                  <p style={{ fontWeight: 800, fontSize: "15px" }}>{entry.show}</p>
                  {entry.episode && <p className="mono" style={{ fontSize: "11px", color: "#14140f99" }}>{entry.episode}</p>}
                </div>
                <button onClick={() => remove(entry.id)} style={{ background: "none", border: "none", cursor: "pointer", flexShrink: 0 }} aria-label="Delete entry">
                  <Trash2 size={16} color="#E31E24" />
                </button>
              </div>
              <p style={{ fontSize: "14px", lineHeight: 1.4, marginBottom: "10px" }}>"{entry.thought}"</p>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span className="mono" style={{ fontSize: "10px", color: "#14140f77" }}>{entry.date}</span>
                <button
                  onClick={() => shareEntry(entry)}
                  disabled={status === "working"}
                  className="mono"
                  style={{ padding: "6px 12px", border: "2px solid #14140f", background: status === "done" ? "#00A651" : "#FAF9F5", fontWeight: 700, fontSize: "11px", cursor: "pointer", display: "flex", alignItems: "center", gap: "5px" }}
                >
                  <Share2 size={12} /> {status === "working" ? "Rendering…" : status === "done" ? "Done!" : "Share"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TheoryVaultTool() {
  const [theories, setTheories] = useState([]);
  const [draft, setDraft] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get("fan-theories", false);
        if (res && res.value) setTheories(JSON.parse(res.value));
      } catch (e) {}
      finally { setLoaded(true); }
    })();
  }, []);

  const save = async (next) => {
    setTheories(next);
    try { await storage.set("fan-theories", JSON.stringify(next), false); } catch (e) { console.error(e); }
  };

  const add = () => {
    if (!draft.trim()) return;
    save([{ id: Date.now(), text: draft.trim() }, ...theories]);
    setDraft("");
  };

  const remove = (id) => save(theories.filter((t) => t.id !== id));

  return (
    <div>
      <textarea value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Drop a theory — no matter how wild..." className="mono" style={{ width: "100%", minHeight: "80px", padding: "10px", border: "2px solid #14140f", fontSize: "13px", marginBottom: "10px", boxSizing: "border-box" }} />
      <button onClick={add} className="mono" style={{ padding: "8px 16px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer", marginBottom: "18px" }}>
        Save theory
      </button>
      {loaded && theories.length === 0 && <p className="mono" style={{ fontSize: "13px", color: "#14140f99" }}>Nothing saved yet.</p>}
      <div style={{ display: "grid", gap: "10px" }}>
        {theories.map((t) => (
          <div key={t.id} style={{ display: "flex", justifyContent: "space-between", gap: "10px", padding: "10px", border: "2px solid #14140f", background: "#FAF9F5" }}>
            <p style={{ fontSize: "13px", lineHeight: 1.4 }}>{t.text}</p>
            <button onClick={() => remove(t.id)} style={{ background: "none", border: "none", cursor: "pointer", flexShrink: 0 }} aria-label="Delete"><Trash2 size={16} color="#E31E24" /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

function VillainSpotlightTool() {
  const dayOfYear = (() => {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 0);
    const diff = now - start;
    return Math.floor(diff / (1000 * 60 * 60 * 24));
  })();
  const dayIndex = dayOfYear % VILLAINS.length;
  const monthIndex = new Date().getMonth() % VILLAINS.length;

  const [mode, setMode] = useState("day");
  const [browseIdx, setBrowseIdx] = useState(dayIndex);

  const activeIdx = mode === "day" ? dayIndex : mode === "month" ? monthIndex : browseIdx;
  const v = VILLAINS[activeIdx];

  return (
    <div>
      <div style={{ display: "flex", gap: "8px", marginBottom: "16px", flexWrap: "wrap" }}>
        {[{ id: "day", label: "Today" }, { id: "month", label: "This Month" }, { id: "browse", label: "Browse" }].map((m) => (
          <button key={m.id} onClick={() => { setMode(m.id); if (m.id === "browse") setBrowseIdx(dayIndex); }} className="mono" style={{ padding: "6px 12px", border: "2px solid #14140f", background: mode === m.id ? "#14140f" : "#FAF9F5", color: mode === m.id ? "#FAF9F5" : "#14140f", fontSize: "12px", fontWeight: 700, cursor: "pointer" }}>
            {m.label}
          </button>
        ))}
      </div>
      <p className="mono" style={{ fontSize: "11px", color: "#14140f99", marginBottom: "6px" }}>{v.universe} · {v.show}</p>
      <p style={{ fontWeight: 800, fontSize: "20px", marginBottom: "12px" }}>{v.name}</p>
      <p style={{ fontSize: "14px", lineHeight: 1.4, marginBottom: "18px" }}>{v.blurb}</p>
      {mode === "browse" && (
        <button onClick={() => setBrowseIdx((browseIdx + 1) % VILLAINS.length)} className="mono" style={{ padding: "8px 16px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>
          Next villain →
        </button>
      )}
    </div>
  );
}

function RewatchTool() {
  const [log, setLog] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const todayKey = dateKey(new Date());

  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get("rewatch-log", false);
        if (res && res.value) setLog(JSON.parse(res.value));
      } catch (e) {}
      finally { setLoaded(true); }
    })();
  }, []);

  const save = async (next) => {
    setLog(next);
    try { await storage.set("rewatch-log", JSON.stringify(next), false); } catch (e) { console.error(e); }
  };

  const toggleToday = () => {
    if (log.includes(todayKey)) save(log.filter((d) => d !== todayKey));
    else save([...log, todayKey]);
  };

  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push(dateKey(d));
  }

  let streak = 0;
  for (let i = 0; i < days.length; i++) {
    const d = days[days.length - 1 - i];
    if (log.includes(d)) streak++;
    else break;
  }

  return (
    <div>
      <div style={{ display: "flex", gap: "16px", marginBottom: "18px", alignItems: "center" }}>
        <p className="mono" style={{ fontSize: "13px" }}><Repeat size={14} style={{ verticalAlign: "-2px" }} /> Current streak: <strong>{loaded ? streak : "…"}</strong> day{streak === 1 ? "" : "s"}</p>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: "6px", marginBottom: "18px" }}>
        {days.map((d) => {
          const watched = log.includes(d);
          const isToday = d === todayKey;
          return (
            <div key={d} style={{ aspectRatio: "1", border: "2px solid #14140f", background: watched ? "#FFC700" : "#FAF9F5", display: "flex", alignItems: "center", justifyContent: "center", outline: isToday ? "2px solid #E31E24" : "none", outlineOffset: "-4px" }}>
              <span className="mono" style={{ fontSize: "10px" }}>{Number(d.slice(8, 10))}</span>
            </div>
          );
        })}
      </div>
      <button onClick={toggleToday} className="mono" style={{ padding: "8px 16px", border: "2px solid #14140f", background: log.includes(todayKey) ? "#FAF9F5" : "#14140f", color: log.includes(todayKey) ? "#14140f" : "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>
        {log.includes(todayKey) ? "Unmark today" : "Mark today as watched"}
      </button>
    </div>
  );
}

function CountdownTool() {
  const [items, setItems] = useState([]);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [now, setNow] = useState(Date.now());
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get("countdowns", false);
        if (res && res.value) setItems(JSON.parse(res.value));
      } catch (e) {}
      finally { setLoaded(true); }
    })();
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000 * 30);
    return () => clearInterval(t);
  }, []);

  const save = async (next) => {
    setItems(next);
    try { await storage.set("countdowns", JSON.stringify(next), false); } catch (e) { console.error(e); }
  };

  const add = () => {
    if (!title.trim() || !date) return;
    save([...items, { id: Date.now(), title: title.trim(), date }]);
    setTitle("");
    setDate("");
  };

  const remove = (id) => save(items.filter((i) => i.id !== id));

  const format = (targetDate) => {
    const diff = new Date(targetDate).getTime() - now;
    if (diff <= 0) return "It's here! 🎉";
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
    return `${days}d ${hours}h left`;
  };

  return (
    <div>
      <div style={{ display: "grid", gap: "8px", marginBottom: "18px" }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What are you counting down to?" className="mono" style={{ padding: "8px", border: "2px solid #14140f", fontSize: "13px" }} />
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mono" style={{ padding: "8px", border: "2px solid #14140f", fontSize: "13px" }} />
        <button onClick={add} className="mono" style={{ padding: "8px 16px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>
          Add countdown
        </button>
      </div>
      {loaded && items.length === 0 && <p className="mono" style={{ fontSize: "13px", color: "#14140f99" }}>No countdowns yet — add a release date above.</p>}
      <div style={{ display: "grid", gap: "10px" }}>
        {items.map((i) => (
          <div key={i.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 12px", border: "2px solid #14140f", background: "#FAF9F5" }}>
            <div>
              <p style={{ fontWeight: 700, fontSize: "14px" }}>{i.title}</p>
              <p className="mono" style={{ fontSize: "12px", color: "#14140f99" }}>{format(i.date)}</p>
            </div>
            <button onClick={() => remove(i.id)} style={{ background: "none", border: "none", cursor: "pointer" }} aria-label="Remove"><Trash2 size={18} color="#E31E24" /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

function RiddlerTool() {
  const [streak, setStreak] = useState(0);
  const [best, setBest] = useState(0);
  const [qIndex, setQIndex] = useState(getDayIndex() % RIDDLES.length);
  const [picked, setPicked] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const burst = useBurst();

  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get("riddler-streak", false);
        if (res && res.value) {
          const data = JSON.parse(res.value);
          setStreak(data.streak || 0);
          setBest(data.best || 0);
        }
      } catch (e) {}
      finally { setLoaded(true); }
    })();
  }, []);

  const save = async (nextStreak, nextBest) => {
    try { await storage.set("riddler-streak", JSON.stringify({ streak: nextStreak, best: nextBest }), false); }
    catch (e) { console.error(e); }
  };

  const item = RIDDLES[qIndex];

  const choose = (idx) => {
    if (picked !== null) return;
    setPicked(idx);
    const correct = idx === item.answer;
    burst(correct ? "SOLVED!" : "NOPE!", correct ? "#00A651" : "#B8B8B8");
    const nextStreak = correct ? streak + 1 : 0;
    const nextBest = Math.max(best, nextStreak);
    setStreak(nextStreak);
    setBest(nextBest);
    save(nextStreak, nextBest);
  };

  const next = () => {
    setPicked(null);
    setQIndex((qIndex + 1) % RIDDLES.length);
  };

  return (
    <div>
      <div style={{ display: "flex", gap: "16px", marginBottom: "16px" }}>
        <div className="mono" style={{ fontSize: "13px" }}>Streak: <strong style={{ color: "#00A651" }}>{loaded ? streak : "…"}</strong></div>
        <div className="mono" style={{ fontSize: "13px", color: "#14140f99" }}>Best: {loaded ? best : "…"}</div>
      </div>
      <div style={{ border: "2px dashed #00A651", padding: "14px", marginBottom: "16px", background: "#00A65112" }}>
        <p className="mono" style={{ fontSize: "12px", fontWeight: 700, color: "#00A651", marginBottom: "8px" }}>
          RIDDLE ME THIS<span style={{ opacity: 0.6 }}>...</span>
        </p>
        <p style={{ fontWeight: 700, fontSize: "16px", fontStyle: "italic", lineHeight: 1.4 }}>{item.riddle}</p>
      </div>
      <div style={{ display: "grid", gap: "8px" }}>
        {item.options.map((opt, idx) => {
          let bg = "#FAF9F5";
          if (picked !== null) {
            if (idx === item.answer) bg = "#00A65155";
            else if (idx === picked) bg = "#EC008C55";
          }
          return (
            <button key={idx} onClick={() => choose(idx)} className="mono" style={{ textAlign: "left", padding: "10px 12px", border: "2px solid #14140f", background: bg, cursor: picked === null ? "pointer" : "default", fontSize: "13px" }}>
              {opt}
            </button>
          );
        })}
      </div>
      {picked !== null && (
        <button onClick={next} className="mono" style={{ marginTop: "14px", padding: "8px 16px", border: "2px solid #14140f", background: "#00A651", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>
          Next riddle →
        </button>
      )}
    </div>
  );
}

function MoodHubView() {
  const { tmdbKey } = useTmdbKeyCtx();
  const [customMoods, setCustomMoods] = useState([]);
  const [moodsLoaded, setMoodsLoaded] = useState(false);
  const [moodTaps, setMoodTaps] = useState({});
  const [selectedMood, setSelectedMood] = useState(MOOD_HUB[0].id);
  const [expandedIdx, setExpandedIdx] = useState(null);
  const [dayIndex, setDayIndex] = useState(getDayIndex());
  const [showMoodForm, setShowMoodForm] = useState(false);
  const [moodLabel, setMoodLabel] = useState("");
  const [moodEmoji, setMoodEmoji] = useState("🎬");
  const [draftPicks, setDraftPicks] = useState([]);
  const [pickShow, setPickShow] = useState("");
  const [pickEpisode, setPickEpisode] = useState("S1E1 – Series Premiere");
  const [pickBadge, setPickBadge] = useState("Standalone Story • No Prior Context Needed");
  const [pickWhy, setPickWhy] = useState("");
  const [discoverStatus, setDiscoverStatus] = useState("idle");
  const [discoveredShows, setDiscoveredShows] = useState([]);

  useEffect(() => {
    (async () => {
      try {
        const [moodsRes, tapsRes] = await Promise.all([
          storage.get("custom-moods", false).catch(() => null),
          storage.get("mood-taps", false).catch(() => null),
        ]);
        if (moodsRes && moodsRes.value) setCustomMoods(JSON.parse(moodsRes.value));
        if (tapsRes && tapsRes.value) setMoodTaps(JSON.parse(tapsRes.value));
      } catch (e) {}
      finally { setMoodsLoaded(true); }
    })();
  }, []);

  useEffect(() => {
    const t = setInterval(() => {
      const d = getDayIndex();
      setDayIndex((prev) => (prev !== d ? d : prev));
    }, 60 * 1000);
    return () => clearInterval(t);
  }, []);

  const trackTap = async (id) => {
    const next = { ...moodTaps, [id]: (moodTaps[id] || 0) + 1 };
    setMoodTaps(next);
    try { await storage.set("mood-taps", JSON.stringify(next), false); } catch (e) { console.error(e); }
  };

  const allMoods = [...MOOD_HUB, ...customMoods];
  const mood = allMoods.find((m) => m.id === selectedMood) || allMoods[0];
  const picks = getDailyPicks(mood.pool, dayIndex, 3);
  const accentCycle = ["cyan", "magenta", "yellow", "red"];

  useEffect(() => {
    let cancelled = false;
    if (!tmdbKey || !mood.genreIds) {
      setDiscoveredShows([]);
      setDiscoverStatus("idle");
      return;
    }
    (async () => {
      setDiscoverStatus("loading");
      try {
        const cacheKey = `mood-discover-${mood.id}`;
        const cacheRes = await storage.get(cacheKey, false).catch(() => null);
        if (cacheRes && cacheRes.value) {
          const cached = JSON.parse(cacheRes.value);
          if (cached.dayIndex === dayIndex && cached.shows && cached.shows.length) {
            if (!cancelled) { setDiscoveredShows(cached.shows); setDiscoverStatus("success"); }
            return;
          }
        }
        // Rotate which results page we pull so the picks change day to day, not just cache-refresh.
        const page = 1 + (dayIndex % 5);
        const results = await discoverByGenre(tmdbKey, mood.genreIds, page);
        const curatedNames = new Set(mood.pool.map((p) => p.show.toLowerCase()));
        const filtered = results.filter((r) => !curatedNames.has((r.name || "").toLowerCase())).slice(0, 3);
        if (!cancelled) {
          setDiscoveredShows(filtered);
          setDiscoverStatus("success");
        }
        await storage.set(cacheKey, JSON.stringify({ dayIndex, shows: filtered }), false).catch(() => {});
      } catch (e) {
        if (!cancelled) setDiscoverStatus("error");
      }
    })();
    return () => { cancelled = true; };
  }, [tmdbKey, mood.id, mood.genreIds, dayIndex]);

  const totalTaps = Object.values(moodTaps).reduce((a, b) => a + b, 0);
  const topMoods = allMoods
    .map((m) => ({ id: m.id, emoji: m.emoji, label: m.label, accent: m.accent, count: moodTaps[m.id] || 0 }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
    .map((m) => ({ ...m, percent: totalTaps > 0 ? Math.round((m.count / totalTaps) * 100) : 0 }));

  const addDraftPick = () => {
    if (!pickShow.trim()) return;
    setDraftPicks([...draftPicks, { show: pickShow.trim(), episode: pickEpisode, badge: pickBadge, why: pickWhy.trim() || "Because you said so." }]);
    setPickShow(""); setPickWhy("");
  };

  const removeDraftPick = (idx) => setDraftPicks(draftPicks.filter((_, i) => i !== idx));

  const saveCustomMood = () => {
    if (!moodLabel.trim() || draftPicks.length === 0) return;
    const newMood = {
      id: `custom-${Date.now()}`,
      label: moodLabel.trim(),
      emoji: moodEmoji || "🎬",
      accent: accentCycle[customMoods.length % accentCycle.length],
      pool: draftPicks,
      custom: true,
    };
    const next = [...customMoods, newMood];
    setCustomMoods(next);
    try { storage.set("custom-moods", JSON.stringify(next), false); } catch (e) { console.error(e); }
    setMoodLabel(""); setMoodEmoji("🎬"); setDraftPicks([]);
    setShowMoodForm(false);
    setSelectedMood(newMood.id);
  };

  const removeCustomMood = (id) => {
    const next = customMoods.filter((m) => m.id !== id);
    setCustomMoods(next);
    try { storage.set("custom-moods", JSON.stringify(next), false); } catch (e) { console.error(e); }
    if (selectedMood === id) setSelectedMood(MOOD_HUB[0].id);
  };

  return (
    <main style={{ padding: "16px" }}>
      <p className="mono" style={{ fontSize: "12px", color: "#14140f99", marginBottom: "4px" }}>MOOD HUB 🎭</p>
      <p style={{ fontWeight: 800, fontSize: "20px", marginBottom: "4px" }}>Feel it. Tap it. Watch it. ⚡</p>
      <p style={{ fontSize: "13px", color: "#14140f99", marginBottom: "18px" }}>Pick a mood — picks refresh daily at midnight, your device's clock.</p>

      <TopMoodsStatsCard moods={totalTaps > 0 ? topMoods : []} />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "10px", marginBottom: "16px" }}>
        {allMoods.map((m) => {
          const active = selectedMood === m.id;
          return (
            <div key={m.id} style={{ position: "relative" }}>
              <button
                onClick={() => { setSelectedMood(m.id); setExpandedIdx(null); trackTap(m.id); }}
                className="mono"
                style={{
                  width: "100%", padding: "14px 10px", border: "2px solid #14140f", cursor: "pointer", textAlign: "left",
                  background: active ? ACCENTS[m.accent] : "#FAF9F5", fontWeight: 700, fontSize: "13px",
                  boxShadow: active ? "3px 3px 0 #14140f" : "none",
                }}
              >
                <div style={{ fontSize: "20px", marginBottom: "4px" }}>{m.emoji}</div>
                {m.label}{m.custom ? " ★" : ""}
              </button>
              {m.custom && (
                <button onClick={() => removeCustomMood(m.id)} style={{ position: "absolute", top: "4px", right: "4px", background: "#FAF9F5", border: "1px solid #14140f", cursor: "pointer", padding: "2px" }} aria-label="Delete mood">
                  <X size={12} />
                </button>
              )}
            </div>
          );
        })}
        <button
          onClick={() => setShowMoodForm((s) => !s)}
          className="mono"
          style={{ padding: "14px 10px", border: "2px dashed #14140f", cursor: "pointer", textAlign: "left", background: showMoodForm ? "#14140f" : "#FAF9F5", color: showMoodForm ? "#FAF9F5" : "#14140f", fontWeight: 700, fontSize: "13px" }}
        >
          <div style={{ fontSize: "20px", marginBottom: "4px" }}><PlusCircle size={20} /></div>
          New Mood
        </button>
      </div>

      {showMoodForm && (
        <div className="panel" style={{ ...panelStyle, padding: "16px", marginBottom: "24px" }}>
          <p style={{ fontWeight: 800, fontSize: "15px", marginBottom: "10px" }}>Create a mood</p>
          <div style={{ display: "flex", gap: "8px", marginBottom: "10px" }}>
            <input value={moodEmoji} onChange={(e) => setMoodEmoji(e.target.value)} className="mono" style={{ width: "56px", padding: "8px", border: "2px solid #14140f", fontSize: "16px", textAlign: "center" }} maxLength={4} />
            <input value={moodLabel} onChange={(e) => setMoodLabel(e.target.value)} placeholder="Mood name (e.g. Sunday Reset)" className="mono" style={{ flex: 1, padding: "8px", border: "2px solid #14140f", fontSize: "13px" }} />
          </div>

          <p className="mono" style={{ fontSize: "11px", color: "#14140f99", marginBottom: "6px" }}>Add picks for this mood</p>
          <div style={{ display: "grid", gap: "8px", marginBottom: "10px" }}>
            <input value={pickShow} onChange={(e) => setPickShow(e.target.value)} placeholder="Show name" className="mono" style={{ padding: "8px", border: "2px solid #14140f", fontSize: "13px" }} />
            <input value={pickEpisode} onChange={(e) => setPickEpisode(e.target.value)} placeholder="Episode starter" className="mono" style={{ padding: "8px", border: "2px solid #14140f", fontSize: "13px" }} />
            <select value={pickBadge} onChange={(e) => setPickBadge(e.target.value)} className="mono" style={{ padding: "8px", border: "2px solid #14140f", fontSize: "12px" }}>
              <option>Standalone Story • No Prior Context Needed</option>
              <option>Serialized • Start From Season 1</option>
              <option>Serialized • Prior Context Recommended</option>
              <option>Serialized • Some Prior Context Helpful</option>
            </select>
            <textarea value={pickWhy} onChange={(e) => setPickWhy(e.target.value)} placeholder="Why this fits the mood" className="mono" style={{ padding: "8px", border: "2px solid #14140f", fontSize: "13px", minHeight: "50px", boxSizing: "border-box" }} />
            <button onClick={addDraftPick} className="mono" style={{ padding: "8px 14px", border: "2px solid #14140f", background: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>+ Add pick</button>
          </div>

          {draftPicks.length > 0 && (
            <div style={{ display: "grid", gap: "6px", marginBottom: "14px" }}>
              {draftPicks.map((p, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 10px", border: "2px solid #14140f", background: "#FAF9F5" }}>
                  <p className="mono" style={{ fontSize: "12px" }}>{p.show}</p>
                  <button onClick={() => removeDraftPick(i)} style={{ background: "none", border: "none", cursor: "pointer" }} aria-label="Remove pick"><Trash2 size={14} color="#E31E24" /></button>
                </div>
              ))}
            </div>
          )}

          <button onClick={saveCustomMood} className="mono" style={{ padding: "8px 16px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}>
            Save mood ({draftPicks.length} pick{draftPicks.length === 1 ? "" : "s"})
          </button>
        </div>
      )}

      <div style={{ display: "grid", gap: "16px" }}>
        {picks.map((p, i) => {
          const isOpen = expandedIdx === i;
          return (
            <div
              key={p.show + i}
              className="panel"
              style={{ ...panelStyle, padding: 0, overflow: "hidden", cursor: "pointer" }}
              onClick={() => setExpandedIdx(isOpen ? null : i)}
            >
              <div style={{ background: ACCENTS[mood.accent], borderBottom: "3px solid #14140f", padding: "8px 14px" }}>
                <span className="mono" style={{ fontSize: "11px", fontWeight: 700 }}>{mood.emoji} {mood.label}</span>
              </div>
              <div style={{ padding: "16px", display: "flex", gap: "12px" }}>
                <PosterThumb apiKey={tmdbKey} showName={p.show} size="w154" style={{ width: "64px", height: "94px", flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h3 style={{ fontWeight: 800, fontSize: "18px", marginBottom: "6px" }}>{p.show}</h3>
                  <p className="mono" style={{ fontSize: "12px", color: "#14140f99", marginBottom: "8px" }}>🎬 {p.episode}</p>
                  <span className="mono" style={{ fontSize: "10px", fontWeight: 700, border: "2px solid #14140f", padding: "3px 8px", display: "inline-block" }}>
                    🏷️ {p.badge}
                  </span>
                  {isOpen && (
                    <div style={{ marginTop: "12px", paddingTop: "12px", borderTop: "2px dashed #14140f55" }}>
                      <p style={{ fontSize: "13px", lineHeight: 1.4 }}>💡 {p.why}</p>
                    </div>
                  )}
                  <p className="mono" style={{ fontSize: "10px", color: "#14140f77", marginTop: "10px" }}>
                    {isOpen ? "tap to collapse" : "tap for more"}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {tmdbKey && mood.genreIds && (
        <div style={{ marginTop: "24px" }}>
          <p className="mono" style={{ fontSize: "12px", fontWeight: 700, marginBottom: "12px" }}>
            🔍 MORE MATCHES, PULLED LIVE
          </p>
          {discoverStatus === "loading" && <p className="mono" style={{ fontSize: "12px", color: "#14140f99" }}>Finding real shows that fit this mood…</p>}
          {discoverStatus === "error" && <p className="mono" style={{ fontSize: "12px", color: "#E31E24" }}>Couldn't reach TMDb for this one.</p>}
          {discoverStatus === "success" && discoveredShows.length === 0 && (
            <p className="mono" style={{ fontSize: "12px", color: "#14140f99" }}>No extra matches beyond the curated picks today.</p>
          )}
          {discoverStatus === "success" && discoveredShows.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: "12px" }}>
              {discoveredShows.map((s) => (
                <div key={s.id} className="panel" style={{ ...panelStyle, padding: "10px" }}>
                  {s.poster_path && (
                    <img src={posterUrl(s.poster_path, "w200")} alt={s.name} style={{ width: "100%", height: "auto", border: "2px solid #14140f", marginBottom: "6px", display: "block" }} />
                  )}
                  <p style={{ fontWeight: 700, fontSize: "12px", lineHeight: 1.3 }}>{s.name}</p>
                  <p className="mono" style={{ fontSize: "10px", color: "#14140f99", marginTop: "2px" }}>Genre match · not yet curated</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </main>
  );
}

function RecapTool() {
  const [stats, setStats] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    (async () => setStats(await readAllStats()))();
  }, []);

  if (!stats) return <p className="mono" style={{ fontSize: "13px", color: "#14140f99" }}>Building your recap…</p>;

  const badgeCount = BADGES.filter((b) => b.check(stats)).length;

  const lines = [
    "🎭 MY CARTOON-VERSE DAILY RECAP",
    `🏅 Badges unlocked: ${badgeCount}/${BADGES.length}`,
    `⭐ Favorites saved: ${stats.favorites}`,
    `🔥 Best trivia streak: ${stats.triviaBest}`,
    `🟢 Best riddle streak: ${stats.riddlerBest}`,
    `✅ Watchlist completed: ${stats.watchlistCompleted}`,
    `📅 Current rewatch streak: ${stats.rewatchStreak} day${stats.rewatchStreak === 1 ? "" : "s"}`,
    stats.alignmentDone ? `🧭 Alignment: ${stats.alignmentResult}` : null,
    stats.villainQuizDone ? `🦹 Supervillain match: ${stats.villainQuizResult}` : null,
    stats.bracketDone ? `🏆 Bracket champ: ${stats.bracketChampion}` : null,
    stats.villainBracketDone ? `🏆 Marvel vs DC champ: ${stats.villainBracketChampion}` : null,
  ].filter(Boolean);

  const summaryText = lines.join("\n");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summaryText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) { console.error(e); }
  };

  return (
    <div>
      <div style={{ border: "3px solid #14140f", background: "#FFC700", padding: "16px", marginBottom: "16px" }}>
        <p style={{ fontWeight: 800, fontSize: "16px", marginBottom: "10px" }}>🎭 My Cartoon-Verse Recap</p>
        <div style={{ display: "grid", gap: "6px" }} className="mono">
          {lines.slice(1).map((l, i) => (
            <p key={i} style={{ fontSize: "12px" }}>{l}</p>
          ))}
        </div>
      </div>
      <button onClick={copy} className="mono" style={{ padding: "10px 18px", border: "2px solid #14140f", background: copied ? "#00A651" : "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: "6px" }}>
        <Share2 size={14} /> {copied ? "Copied!" : "Copy recap to share"}
      </button>
    </div>
  );
}

function wrapCanvasText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = text.split(" ");
  let line = "";
  let curY = y;
  const lines = [];
  for (let i = 0; i < words.length; i++) {
    const testLine = line + words[i] + " ";
    if (ctx.measureText(testLine).width > maxWidth && line !== "") {
      lines.push(line.trim());
      line = words[i] + " ";
    } else {
      line = testLine;
    }
  }
  lines.push(line.trim());
  lines.forEach((l) => {
    ctx.fillText(l, x, curY);
    curY += lineHeight;
  });
  return curY;
}

async function shareOrDownloadImage(canvas, filename, shareText) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  try {
    const file = new File([blob], filename, { type: "image/png" });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: "Cartoon-Verse Daily", text: shareText || "" });
      return "shared";
    }
  } catch (e) {
    if (e && e.name === "AbortError") return "cancelled";
    // fall through to download
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return "downloaded";
}

async function drawMoodsShareImage(moods) {
  try { await document.fonts.ready; } catch (e) {}
  const W = 1080, H = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#EFEEE9";
  ctx.fillRect(0, 0, W, H);

  const pad = 64;
  ctx.fillStyle = "#FAF9F5";
  ctx.fillRect(pad, pad, W - pad * 2, H - pad * 2);
  ctx.lineWidth = 14;
  ctx.strokeStyle = "#14140f";
  ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);

  ctx.fillStyle = "#14140f";
  ctx.fillRect(pad, pad, W - pad * 2, 140);
  ctx.fillStyle = "#FAF9F5";
  ctx.textBaseline = "middle";
  ctx.font = "800 56px Archivo, sans-serif";
  ctx.fillText("📊 Top Moods", pad + 44, pad + 72);

  let y = pad + 250;
  const rowGap = (H - pad * 2 - 340) / Math.max(moods.length, 1);
  moods.forEach((m) => {
    const isZero = m.percent === 0;
    const fillColor = isZero ? "#B8B8B8" : (ACCENTS[m.accent] || "#FFC700");

    ctx.fillStyle = "#14140f";
    ctx.textAlign = "left";
    ctx.font = "700 42px Archivo, sans-serif";
    ctx.fillText(`${m.emoji}  ${m.label}`, pad + 44, y);

    ctx.textAlign = "right";
    ctx.font = "700 42px 'Space Mono', monospace";
    ctx.fillText(`${m.percent}%`, W - pad - 44, y);
    ctx.textAlign = "left";

    const barY = y + 34;
    const barW = W - pad * 2 - 88;
    const barH = 36;
    ctx.strokeStyle = "#14140f";
    ctx.lineWidth = 5;
    ctx.strokeRect(pad + 44, barY, barW, barH);
    const fillW = isZero ? barW * 0.06 : barW * (m.percent / 100);
    ctx.fillStyle = fillColor;
    ctx.fillRect(pad + 44, barY, Math.max(fillW, 4), barH);

    y += rowGap;
  });

  ctx.fillStyle = "#14140f99";
  ctx.font = "700 28px 'Space Mono', monospace";
  ctx.fillText("CARTOON-VERSE DAILY · MOOD HUB", pad + 44, H - pad - 34);

  return canvas;
}

async function drawJournalShareImage(entry) {
  try { await document.fonts.ready; } catch (e) {}
  const W = 1080, H = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#EFEEE9";
  ctx.fillRect(0, 0, W, H);

  const pad = 64;
  ctx.fillStyle = "#FAF9F5";
  ctx.fillRect(pad, pad, W - pad * 2, H - pad * 2);
  ctx.lineWidth = 14;
  ctx.strokeStyle = "#14140f";
  ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);

  ctx.fillStyle = "#14140f";
  ctx.fillRect(pad, pad, W - pad * 2, 140);
  ctx.fillStyle = "#FAF9F5";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = "800 52px Archivo, sans-serif";
  ctx.fillText("📝 Episode Journal", pad + 44, pad + 72);

  ctx.fillStyle = "#14140f";
  ctx.font = "800 46px Archivo, sans-serif";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(entry.show, pad + 44, pad + 240);

  ctx.font = "700 32px 'Space Mono', monospace";
  ctx.fillStyle = "#14140f99";
  ctx.fillText(entry.episode || "", pad + 44, pad + 290);

  ctx.font = "500 38px Archivo, sans-serif";
  ctx.fillStyle = "#14140f";
  wrapCanvasText(ctx, `"${entry.thought}"`, pad + 44, pad + 380, W - pad * 2 - 88, 52);

  ctx.font = "700 26px 'Space Mono', monospace";
  ctx.fillStyle = "#14140f99";
  ctx.fillText(entry.date || "", pad + 44, H - pad - 76);
  ctx.fillText("CARTOON-VERSE DAILY · MY THOUGHTS", pad + 44, H - pad - 34);

  return canvas;
}

function ShareMoodsImageButton({ moods }) {
  const [status, setStatus] = useState("idle");

  const handleShare = async () => {
    setStatus("working");
    try {
      const canvas = await drawMoodsShareImage(moods);
      const result = await shareOrDownloadImage(canvas, `top-moods-${dateKey(new Date())}.png`, "My Top Moods on Cartoon-Verse Daily");
      setStatus(result === "cancelled" ? "idle" : "done");
      if (result !== "cancelled") setTimeout(() => setStatus("idle"), 2200);
    } catch (e) {
      console.error(e);
      setStatus("idle");
    }
  };

  return (
    <button
      onClick={handleShare}
      disabled={status === "working"}
      className="mono"
      style={{ marginTop: "16px", padding: "8px 16px", border: "2px solid #14140f", background: status === "done" ? "#00A651" : "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: "6px" }}
    >
      <Share2 size={14} /> {status === "working" ? "Rendering…" : status === "done" ? "Done!" : "Share as image"}
    </button>
  );
}

function TopMoodsStatsCard({ moods }) {
  const hasData = moods && moods.length > 0;

  return (
    <div className="panel" style={{ ...panelStyle, padding: "18px", marginBottom: "22px" }}>
      <p className="mono" style={{ fontSize: "12px", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: hasData ? "16px" : "6px" }}>
        📊 Top Moods
      </p>

      {!hasData && (
        <p style={{ fontSize: "13px", color: "#14140f99" }}>Tap a mood below and this starts tracking your top 3.</p>
      )}

      {hasData && (
        <div style={{ display: "grid", gap: "14px" }}>
          {moods.map((m, i) => {
            const isZero = m.percent === 0;
            const fillColor = isZero ? "#B8B8B8" : ACCENTS[m.accent];
            const fillWidth = isZero ? "6%" : `${m.percent}%`;
            return (
              <div key={m.id + i}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px", gap: "8px" }}>
                  <span style={{ fontWeight: 700, fontSize: "13px", display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                    <span>{m.emoji}</span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.label}</span>
                  </span>
                  <span className="mono" style={{ fontWeight: 700, fontSize: "13px", flexShrink: 0 }}>{m.percent}%</span>
                </div>
                <div style={{ height: "14px", border: "2px solid #14140f", background: "#FAF9F5", overflow: "hidden" }}>
                  <div style={{ height: "100%", width: fillWidth, background: fillColor }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
      {hasData && <ShareMoodsImageButton moods={moods} />}
    </div>
  );
}

function BackupTool() {
  const [exportStatus, setExportStatus] = useState("idle");
  const [importStatus, setImportStatus] = useState("idle");

  const exportBackup = async () => {
    setExportStatus("working");
    try {
      const listRes = await storage.list(undefined, false);
      const keys = listRes && listRes.keys ? listRes.keys : [];
      const data = {};
      for (const key of keys) {
        try {
          const res = await storage.get(key, false);
          if (res) data[key] = res.value;
        } catch (e) {}
      }
      const payload = { app: "Cartoon-Verse Daily", exportedAt: new Date().toISOString(), data };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `cartoon-verse-backup-${dateKey(new Date())}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setExportStatus("done");
      setTimeout(() => setExportStatus("idle"), 2500);
    } catch (e) {
      console.error(e);
      setExportStatus("idle");
    }
  };

  const importBackup = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setImportStatus("working");
    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const parsed = JSON.parse(evt.target.result);
        const data = parsed.data || parsed;
        const keys = Object.keys(data);
        for (const key of keys) {
          try { await storage.set(key, data[key], false); } catch (err) {}
        }
        setImportStatus("done");
        setTimeout(() => setImportStatus("idle"), 3000);
      } catch (err) {
        console.error(err);
        setImportStatus("error");
        setTimeout(() => setImportStatus("idle"), 3000);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  return (
    <div>
      <p style={{ fontSize: "14px", color: "#14140f99", marginBottom: "18px", lineHeight: 1.4 }}>
        Favorites, streaks, badges, watchlist, custom shows, custom moods — everything lives only on this device. Back it up so a browser clear-out can't wipe it out.
      </p>
      <button
        onClick={exportBackup}
        disabled={exportStatus === "working"}
        className="mono"
        style={{ padding: "10px 18px", border: "2px solid #14140f", background: exportStatus === "done" ? "#00A651" : "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer", marginBottom: "24px", display: "flex", alignItems: "center", gap: "6px" }}
      >
        <Download size={14} /> {exportStatus === "working" ? "Building backup…" : exportStatus === "done" ? "Downloaded!" : "Export backup (.json)"}
      </button>

      <div style={{ borderTop: "2px dashed #14140f55", paddingTop: "18px" }}>
        <p style={{ fontSize: "13px", fontWeight: 700, marginBottom: "10px" }}>Restore from a backup file</p>
        <input type="file" accept="application/json" onChange={importBackup} className="mono" style={{ fontSize: "12px" }} />
        {importStatus === "working" && <p className="mono" style={{ fontSize: "12px", color: "#14140f99", marginTop: "8px" }}>Restoring…</p>}
        {importStatus === "done" && <p className="mono" style={{ fontSize: "12px", color: "#00A651", marginTop: "8px" }}>Restored! Reopen any tool to see it reflected.</p>}
        {importStatus === "error" && <p className="mono" style={{ fontSize: "12px", color: "#E31E24", marginTop: "8px" }}>That file didn't look like a valid backup.</p>}
      </div>
    </div>
  );
}

function LiveDataTool() {
  const { tmdbKey: apiKey, setTmdbKey: saveKey } = useTmdbKeyCtx();
  const [status, setStatus] = useState("idle"); // idle | testing | success | error
  const [errorMsg, setErrorMsg] = useState("");
  const [results, setResults] = useState([]);

  const testConnection = async () => {
    if (!apiKey.trim()) return;
    setStatus("testing");
    setErrorMsg("");
    setResults([]);
    try {
      const url = `https://api.themoviedb.org/3/search/tv?api_key=${encodeURIComponent(apiKey.trim())}&query=SpongeBob&include_adult=false`;
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) {
        setStatus("error");
        setErrorMsg(data && data.status_message ? data.status_message : `Request failed (status ${res.status})`);
        return;
      }
      const top = (data.results || []).slice(0, 3);
      setResults(top);
      setStatus("success");
    } catch (e) {
      setStatus("error");
      setErrorMsg(e && e.message ? e.message : "The request didn't go through at all — this usually means the connection was blocked before it reached TMDb.");
    }
  };

  return (
    <div>
      <div style={{ border: "2px solid #14140f", background: "#EC008C22", padding: "12px", marginBottom: "18px" }}>
        <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "4px" }}>⚠️ EXPERIMENTAL</p>
        <p style={{ fontSize: "13px", lineHeight: 1.4 }}>This tries a real, live call to TMDb from your browser. It either works or it doesn't — this is how we find out.</p>
      </div>

      <p style={{ fontSize: "13px", color: "#14140f99", marginBottom: "10px" }}>Paste your free TMDb API key (v3 auth key, from themoviedb.org → Settings → API):</p>
      <div style={{ display: "flex", gap: "8px", marginBottom: "16px", flexWrap: "wrap" }}>
        <input
          value={apiKey}
          onChange={(e) => saveKey(e.target.value)}
          placeholder="Paste API key here"
          className="mono"
          style={{ flex: 1, minWidth: "180px", padding: "9px", border: "2px solid #14140f", fontSize: "13px" }}
        />
        <button
          onClick={testConnection}
          disabled={!apiKey.trim() || status === "testing"}
          className="mono"
          style={{ padding: "9px 16px", border: "2px solid #14140f", background: !apiKey.trim() ? "#14140f55" : "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: apiKey.trim() ? "pointer" : "default", display: "flex", alignItems: "center", gap: "6px" }}
        >
          <KeyRound size={14} /> {status === "testing" ? "Testing…" : "Test connection"}
        </button>
      </div>

      {status === "success" && (
        <div>
          <p className="mono" style={{ fontSize: "12px", color: "#00A651", fontWeight: 700, marginBottom: "12px" }}>✅ It worked — this is real, live TMDb data:</p>
          <div style={{ display: "grid", gap: "10px" }}>
            {results.map((r) => (
              <div key={r.id} style={{ display: "flex", gap: "12px", padding: "10px", border: "2px solid #14140f", background: "#FAF9F5", alignItems: "center" }}>
                {r.poster_path && (
                  <img src={`https://image.tmdb.org/t/p/w92${r.poster_path}`} alt={r.name} style={{ width: "46px", height: "auto", border: "1px solid #14140f" }} />
                )}
                <div>
                  <p style={{ fontWeight: 800, fontSize: "14px" }}>{r.name}</p>
                  <p className="mono" style={{ fontSize: "11px", color: "#14140f99" }}>First aired: {r.first_air_date || "unknown"}</p>
                </div>
              </div>
            ))}
          </div>
          <p className="mono" style={{ fontSize: "11px", color: "#14140f99", marginTop: "12px" }}>Data provided by TMDb. This confirms live fetches work — the rest of the app can be wired the same way.</p>
        </div>
      )}

      {status === "error" && (
        <div style={{ border: "2px solid #E31E24", background: "#E31E2422", padding: "12px" }}>
          <p className="mono" style={{ fontSize: "12px", fontWeight: 700, color: "#E31E24", marginBottom: "6px" }}>❌ It didn't work</p>
          <p style={{ fontSize: "13px", lineHeight: 1.4 }}>{errorMsg}</p>
          <p style={{ fontSize: "12px", color: "#14140f99", marginTop: "8px", lineHeight: 1.4 }}>
            If this says something about the key being invalid, double-check it was copied fully. If it looks more like a network or fetch failure, that likely means outbound requests are blocked in this preview — which would mean this needs a real deployed site to work, not this chat window.
          </p>
        </div>
      )}
    </div>
  );
}

function ProfilePanel({ onClose, displayName, onNameChange, avatarEmoji, onEmojiChange, avatarColor, onColorChange, memberSince, theme, onThemeChange, supabaseConfigured, supabaseUser, authBusy, onConnectSupabase, onSignUp, onSignIn, onSignOut, onNavigate }) {
  const [stats, setStats] = useState(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(displayName);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [connectUrl, setConnectUrl] = useState("");
  const [connectKey, setConnectKey] = useState("");
  const [connectError, setConnectError] = useState("");
  const [authMode, setAuthMode] = useState("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authMessage, setAuthMessage] = useState("");

  useEffect(() => {
    (async () => setStats(await readAllStats()))();
  }, []);

  const badgeCount = stats ? BADGES.filter((b) => b.check(stats)).length : 0;

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 600, display: "flex", alignItems: "flex-end" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "#14140f77" }} />
      <div className="sheet-up" style={{ position: "relative", width: "100%", maxHeight: "85vh", overflowY: "auto", background: "#FAF9F5", borderTop: "4px solid #14140f", padding: "20px 20px 32px" }}>
        <button onClick={onClose} aria-label="Close profile" style={{ position: "absolute", top: "14px", right: "16px", background: "none", border: "none", cursor: "pointer" }}>
          <X size={22} />
        </button>

        <div style={{ textAlign: "center", marginBottom: "18px" }}>
          <div style={{ position: "relative", display: "inline-block" }}>
            <div
              onClick={() => setPickerOpen((p) => !p)}
              style={{ width: "84px", height: "84px", borderRadius: "50%", border: "3px solid #14140f", background: ACCENTS[avatarColor] || "#FFC700", fontSize: "38px", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto", cursor: "pointer", boxShadow: "3px 3px 0 #14140f" }}
            >
              {avatarEmoji}
            </div>
            <div style={{ position: "absolute", bottom: "-2px", right: "-2px", background: "#14140f", borderRadius: "50%", width: "26px", height: "26px", display: "flex", alignItems: "center", justifyContent: "center", border: "2px solid #FAF9F5" }}>
              <Pencil size={12} color="#FAF9F5" />
            </div>
          </div>

          {pickerOpen && (
            <div style={{ marginTop: "12px", padding: "12px", border: "2px solid #14140f", background: "#EFEEE9", textAlign: "left" }}>
              <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "8px" }}>PICK AN EMOJI</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "12px" }}>
                {AVATAR_EMOJIS.map((e) => (
                  <button key={e} onClick={() => onEmojiChange(e)} style={{ fontSize: "22px", width: "38px", height: "38px", border: e === avatarEmoji ? "2px solid #14140f" : "1px solid #14140f55", background: "#FAF9F5", cursor: "pointer" }}>
                    {e}
                  </button>
                ))}
              </div>
              <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "8px" }}>PICK A COLOR</p>
              <div style={{ display: "flex", gap: "8px" }}>
                {AVATAR_COLORS.map((c) => (
                  <button key={c} onClick={() => onColorChange(c)} style={{ width: "28px", height: "28px", borderRadius: "50%", background: ACCENTS[c], border: c === avatarColor ? "3px solid #14140f" : "1px solid #14140f55", cursor: "pointer" }} />
                ))}
              </div>
            </div>
          )}

          <div style={{ marginTop: "12px" }}>
            {editingName ? (
              <div style={{ display: "flex", gap: "6px", justifyContent: "center" }}>
                <input
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  className="mono"
                  style={{ padding: "6px 10px", border: "2px solid #14140f", fontSize: "15px", textAlign: "center" }}
                  autoFocus
                />
                <button
                  onClick={() => { onNameChange(nameDraft.trim() || "Guest"); setEditingName(false); }}
                  className="mono"
                  style={{ padding: "6px 12px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}
                >
                  Save
                </button>
              </div>
            ) : (
              <p style={{ fontWeight: 800, fontSize: "20px", cursor: "pointer" }} onClick={() => { setNameDraft(displayName); setEditingName(true); }}>
                {displayName} <Pencil size={14} style={{ verticalAlign: "2px", opacity: 0.5 }} />
              </p>
            )}
            <p className="mono" style={{ fontSize: "11px", color: "#14140f99", marginTop: "4px" }}>Member since {memberSince || "today"}</p>
          </div>
        </div>

        <div style={{ border: "2px solid #14140f", padding: "14px", marginBottom: "20px", background: "#EFEEE9" }}>
          <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "10px" }}>ACCOUNT</p>

          {!supabaseConfigured && (
            <div>
              <p style={{ fontSize: "12px", color: "#14140f99", marginBottom: "10px", lineHeight: 1.4 }}>
                Not connected yet. Paste your Supabase project details to enable a real synced account.
              </p>
              <div style={{ display: "grid", gap: "8px" }}>
                <input
                  value={connectUrl}
                  onChange={(e) => setConnectUrl(e.target.value)}
                  placeholder="Project URL"
                  className="mono"
                  style={{ padding: "8px", border: "2px solid #14140f", fontSize: "12px" }}
                />
                <input
                  value={connectKey}
                  onChange={(e) => setConnectKey(e.target.value)}
                  placeholder="anon public key"
                  className="mono"
                  style={{ padding: "8px", border: "2px solid #14140f", fontSize: "12px" }}
                />
                <button
                  onClick={async () => {
                    setConnectError("");
                    const res = await onConnectSupabase(connectUrl, connectKey);
                    if (!res.ok) setConnectError(res.error);
                  }}
                  className="mono"
                  style={{ padding: "8px 14px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}
                >
                  Connect
                </button>
                {connectError && <p style={{ fontSize: "12px", color: "#E31E24" }}>{connectError}</p>}
              </div>
            </div>
          )}

          {supabaseConfigured && !supabaseUser && (
            <div>
              <div style={{ display: "flex", gap: "6px", marginBottom: "10px" }}>
                <button
                  onClick={() => { setAuthMode("signin"); setAuthError(""); setAuthMessage(""); }}
                  className="mono"
                  style={{ flex: 1, padding: "6px", border: "2px solid #14140f", background: authMode === "signin" ? "#14140f" : "#FAF9F5", color: authMode === "signin" ? "#FAF9F5" : "#14140f", fontWeight: 700, fontSize: "12px", cursor: "pointer" }}
                >
                  Sign In
                </button>
                <button
                  onClick={() => { setAuthMode("signup"); setAuthError(""); setAuthMessage(""); }}
                  className="mono"
                  style={{ flex: 1, padding: "6px", border: "2px solid #14140f", background: authMode === "signup" ? "#14140f" : "#FAF9F5", color: authMode === "signup" ? "#FAF9F5" : "#14140f", fontWeight: 700, fontSize: "12px", cursor: "pointer" }}
                >
                  Sign Up
                </button>
              </div>
              <div style={{ display: "grid", gap: "8px" }}>
                <input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  type="email"
                  className="mono"
                  style={{ padding: "8px", border: "2px solid #14140f", fontSize: "12px" }}
                />
                <input
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  type="password"
                  className="mono"
                  style={{ padding: "8px", border: "2px solid #14140f", fontSize: "12px" }}
                />
                <button
                  onClick={async () => {
                    setAuthError(""); setAuthMessage("");
                    const action = authMode === "signin" ? onSignIn : onSignUp;
                    const res = await action(email, password);
                    if (!res.ok) setAuthError(res.error);
                    else if (authMode === "signup") setAuthMessage("Check your email to confirm your account.");
                  }}
                  disabled={authBusy}
                  className="mono"
                  style={{ padding: "8px 14px", border: "2px solid #14140f", background: "#14140f", color: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}
                >
                  {authBusy ? "Working…" : authMode === "signin" ? "Sign In" : "Create Account"}
                </button>
                {authError && <p style={{ fontSize: "12px", color: "#E31E24" }}>{authError}</p>}
                {authMessage && <p style={{ fontSize: "12px", color: "#00A651" }}>{authMessage}</p>}
              </div>
            </div>
          )}

          {supabaseConfigured && supabaseUser && (
            <div>
              <p style={{ fontSize: "13px", marginBottom: "10px" }}>✅ Signed in as <strong>{supabaseUser.email}</strong></p>
              <button
                onClick={onSignOut}
                className="mono"
                style={{ padding: "8px 14px", border: "2px solid #14140f", background: "#FAF9F5", fontWeight: 700, cursor: "pointer" }}
              >
                Sign Out
              </button>
            </div>
          )}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px", marginBottom: "20px" }}>
          <div style={{ border: "2px solid #14140f", padding: "10px", textAlign: "center", background: "#FAF9F5" }}>
            <p style={{ fontWeight: 800, fontSize: "18px" }}>{badgeCount}</p>
            <p className="mono" style={{ fontSize: "10px", color: "#14140f99" }}>badges</p>
          </div>
          <div style={{ border: "2px solid #14140f", padding: "10px", textAlign: "center", background: "#FAF9F5" }}>
            <p style={{ fontWeight: 800, fontSize: "18px" }}>{stats ? stats.favorites : "…"}</p>
            <p className="mono" style={{ fontSize: "10px", color: "#14140f99" }}>favorites</p>
          </div>
          <div style={{ border: "2px solid #14140f", padding: "10px", textAlign: "center", background: "#FAF9F5" }}>
            <p style={{ fontWeight: 800, fontSize: "18px" }}>{stats ? stats.triviaBest : "…"}</p>
            <p className="mono" style={{ fontSize: "10px", color: "#14140f99" }}>best streak</p>
          </div>
        </div>

        <p className="mono" style={{ fontSize: "11px", fontWeight: 700, marginBottom: "8px" }}>THEME</p>
        <div style={{ display: "flex", gap: "8px", marginBottom: "20px" }}>
          {Object.entries(THEMES).map(([key, t]) => (
            <button
              key={key}
              onClick={() => onThemeChange(key)}
              className="mono"
              style={{ flex: 1, padding: "8px 4px", border: theme === key ? "2px solid #14140f" : "1px solid #14140f55", background: t.swatch, fontSize: "10px", fontWeight: 700, cursor: "pointer", color: key === "dark" || key === "villain" ? "#FAF9F5" : "#14140f" }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div style={{ display: "grid", gap: "8px" }}>
          <button onClick={() => onNavigate("playground", "recap")} className="mono tab-btn" style={{ padding: "10px", background: "#FAF9F5", fontWeight: 700, fontSize: "13px", textAlign: "left" }}>
            📊 View my Recap Card
          </button>
          <button onClick={() => onNavigate("playground", "backup")} className="mono tab-btn" style={{ padding: "10px", background: "#FAF9F5", fontWeight: 700, fontSize: "13px", textAlign: "left" }}>
            💾 Backup & Restore
          </button>
        </div>
      </div>
    </div>
  );
}
