package com.statesync.sync;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.TextNode;
import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class MergeEngineTest {
    private final MergeEngine engine = new MergeEngine();

    @Test
    void differentFieldsNoConflict() {
        var r = engine.evaluate(
                Set.of("x"),
                Map.of("x", TextNode.valueOf("A")),
                Map.of("y", TextNode.valueOf("B")),
                Set.of("y")
        );
        assertFalse(r.conflict());
        assertTrue(r.overlap().isEmpty());
    }

    @Test
    void sameFieldDifferentValuesConflict() {
        var r = engine.evaluate(
                Set.of("x"),
                Map.of("x", TextNode.valueOf("A")),
                Map.of("x", TextNode.valueOf("B")),
                Set.of("x")
        );
        assertTrue(r.conflict());
        assertEquals(Set.of("x"), r.overlap());
    }

    @Test
    void identicalWritesNoConflict() {
        JsonNode v = TextNode.valueOf("same");
        var r = engine.evaluate(Set.of("x"), Map.of("x", v), Map.of("x", v), Set.of("x"));
        assertFalse(r.conflict());
    }
}
