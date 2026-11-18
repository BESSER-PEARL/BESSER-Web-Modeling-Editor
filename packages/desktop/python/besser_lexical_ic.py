"""A lexical stand-in for BAF's TensorFlow intent classifier.

The modeling agent routes every turn with one LLM call (its unified classifier). BAF's own,
local classifier is only the safety net: it routes voice transcripts and plain-text events,
and turns where the LLM classifier failed. Upstream it is a small Keras network trained on
each intent's training sentences at startup (TensorFlow: ~1 GB on disk, minutes of training
at every launch). The desktop bundle leaves TensorFlow out by default and installs this
class in its place.

It scores a message against each intent's training sentences by bag-of-words cosine
similarity over the same preprocessed tokens (BAF's stemming pipeline), keeping the best
sentence per intent. An exact match scores 1.0, as in BAF. The agent's `intent_threshold`
still applies, so a message with no close training sentence matches no intent and the
state's fallback runs, which is what the Keras model does for out-of-vocabulary input.
"""

from __future__ import annotations

import math
import re
from collections import Counter
from typing import TYPE_CHECKING

from baf.nlp.intent_classifier.intent_classifier import IntentClassifier
from baf.nlp.intent_classifier.intent_classifier_prediction import IntentClassifierPrediction
from baf.nlp.preprocessing.text_preprocessing import process_text

if TYPE_CHECKING:
    from baf.core.state import State
    from baf.nlp.nlp_engine import NLPEngine

_TOKEN = re.compile(r"[^\W_]+", re.UNICODE)


def tokens(text: str) -> list[str]:
    return _TOKEN.findall(text.lower())


def cosine(a: Counter, b: Counter) -> float:
    if not a or not b:
        return 0.0
    dot = sum(count * b.get(token, 0) for token, count in a.items())
    if dot == 0:
        return 0.0
    norm = math.sqrt(sum(c * c for c in a.values())) * math.sqrt(sum(c * c for c in b.values()))
    return dot / norm


class LexicalIntentClassifier(IntentClassifier):
    """Drop-in for ``SimpleIntentClassifierTF``: same constructor, ``train`` and ``predict``."""

    def __init__(self, nlp_engine: "NLPEngine", state: "State"):
        super().__init__(nlp_engine, state)
        self._sentences: list[tuple[int, str, Counter]] = []
        for index, intent in enumerate(self._state.intents):
            intent.process_training_sentences(self._nlp_engine)
            for sentence in intent.processed_training_sentences:
                self._sentences.append((index, " ".join(tokens(sentence)), Counter(tokens(sentence))))

    def train(self) -> None:
        """Nothing to train: the vectors are the training sentences themselves."""

    def scores(self, sentence: str) -> list[float]:
        normalized = " ".join(tokens(sentence))
        bag = Counter(tokens(sentence))
        best = [0.0] * len(self._state.intents)
        for index, text, vector in self._sentences:
            score = 1.0 if text == normalized and text else cosine(bag, vector)
            if score > best[index]:
                best[index] = score
        return best

    def predict(self, message: str) -> list[IntentClassifierPrediction]:
        message = process_text(message, self._nlp_engine)
        results: list[IntentClassifierPrediction] = []
        ner_prediction = self._state.agent.nlp_engine.ner.predict(self._state, message)
        for ner_sentence, intents in ner_prediction.ner_sentences.items():
            scores = self.scores(ner_sentence)
            for intent in intents:
                index = self._state.intents.index(intent)
                results.append(
                    IntentClassifierPrediction(
                        intent,
                        scores[index],
                        ner_sentence,
                        ner_prediction.intent_matched_parameters[intent],
                    )
                )
        return results
