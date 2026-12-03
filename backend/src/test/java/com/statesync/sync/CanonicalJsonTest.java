package com.statesync.sync;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.statesync.util.CanonicalJson;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class CanonicalJsonTest {
    @Test
    void T_INT_01_keyOrderStable() throws Exception {
        String a = "{\"b\":1,\"a\":2}";
        String b = "{\"a\":2,\"b\":1}";
        assertEquals(CanonicalJson.canonicalize(a), CanonicalJson.canonicalize(b));
        assertEquals(CanonicalJson.sha256OfJson(a), CanonicalJson.sha256OfJson(b));
        ObjectNode n = CanonicalJson.mapper().createObjectNode();
        n.put("schemaVersion", 1);
        ObjectNode fields = n.putObject("fields");
        fields.put("z", "1");
        fields.put("a", "2");
        String canonical = CanonicalJson.canonicalize(n);
        assertEquals("{\"fields\":{\"a\":\"2\",\"z\":\"1\"},\"schemaVersion\":1}", canonical);
    }
}
