"""Alt Uses: common-idea lists and rarity rating.

An idea is rated "common" if it matches a well-known use for the object or if many players
have already written it, "rare" if one or two have, and "unique" if nobody has.
This is statistical rarity, not a judgement of quality. It is a standard way to score the
originality of the Alternate Uses Task. Keep the object names in sync with alt-uses.js.
"""

import re
import unicodedata

MIN_LEN = 3
MAX_LEN = 60
MAX_IDEAS = 30
COMMON_AT = 3   # an idea written by this many players counts as common

STOP_WORDS = {"a", "an", "the", "to", "as", "for", "of", "it", "in", "on", "your", "use", "using", "make", "and"}

# Well-known uses for each object (short key phrases; every word must appear in an idea to match)
SEEDS = {
    "brick": ["doorstop", "paperweight", "build", "wall", "house", "weapon", "throw", "bookend", "hammer",
              "step", "stool", "border", "weight", "smash", "break", "heat"],
    "paperclip": ["bookmark", "lock pick", "reset", "pin", "zipper", "hook", "hold paper", "sim", "eject",
                  "phone stand", "earring", "chain"],
    "newspaper": ["wrap", "fire starter", "pack", "swat", "hat", "paper mache", "clean window", "mat",
                  "origami", "read", "insulation"],
    "bucket": ["carry water", "water", "hat", "stool", "seat", "planter", "plant", "pot", "drum", "storage",
               "cooler", "ice", "mop", "wash"],
    "umbrella": ["rain", "sun", "shade", "walking stick", "cane", "weapon", "decor", "tent", "shelter",
                 "wind"],
    "spoon": ["eat", "stir", "scoop", "catapult", "drum", "percussion", "bend", "dig", "mirror", "measure"],
    "sock": ["puppet", "glove", "mitten", "cover", "bag", "pouch", "dust", "clean", "sandbag", "weight",
             "hand warmer", "rice", "wrap"],
    "coat hanger": ["hang", "antenna", "unlock car", "marshmallow", "roast", "skewer", "reach", "hook",
                    "sculpture", "wire"],
    "tire": ["swing", "planter", "plant", "furniture", "ottoman", "barrier", "playground", "fender",
             "obstacle", "sandbox"],
    "bottle": ["vase", "bird feeder", "watering can", "storage", "lamp", "message", "rolling pin",
               "piggy bank", "bowling", "terrarium", "water"],
}


def _stem(word):
    if len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
        return word[:-1]
    return word


def normalize(text):
    """Lowercase, strip accents and punctuation, drop filler words, and trim plurals."""
    text = unicodedata.normalize("NFD", str(text or ""))
    text = "".join(c for c in text if not unicodedata.combining(c)).lower()
    text = re.sub(r"[^a-z0-9 ]", " ", text)
    words = [_stem(w) for w in text.split() if w not in STOP_WORDS]
    return " ".join(words)


def usable(norm):
    """Is a normalized idea long enough to be worth rating and storing?"""
    return MIN_LEN <= len(norm) <= MAX_LEN


def matches_seed(subject, norm):
    """True if the idea contains every word of any well-known use for the object."""
    words = set(norm.split())
    return any(set(normalize(seed).split()) <= words for seed in SEEDS[subject])


def rarity(subject, norm, seen_count):
    """'common', 'rare' or 'unique' for one normalized idea."""
    if not usable(norm) or matches_seed(subject, norm) or seen_count >= COMMON_AT:
        return "common"
    if seen_count >= 1:
        return "rare"
    return "unique"