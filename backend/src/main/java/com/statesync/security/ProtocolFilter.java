package com.statesync.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.statesync.dto.ApiError;
import jakarta.servlet.FilterChain;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class ProtocolFilter extends OncePerRequestFilter {
    private final int protocol;
    private final ObjectMapper mapper;

    public ProtocolFilter(@Value("${statesync.protocol-version}") int protocol, ObjectMapper mapper) {
        this.protocol = protocol;
        this.mapper = mapper;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws java.io.IOException, jakarta.servlet.ServletException {
        String path = request.getRequestURI();
        if (path.startsWith("/api/") && !path.startsWith("/api/health") && !path.startsWith("/api/v3")) {
            String client = request.getHeader("X-Client-Protocol");
            if (client != null && !client.equals(String.valueOf(protocol))) {
                response.setStatus(426);
                response.setContentType(MediaType.APPLICATION_JSON_VALUE);
                mapper.writeValue(response.getOutputStream(), new ApiError("CLIENT_OUTDATED", "Reload to update", null));
                return;
            }
        }
        chain.doFilter(request, response);
    }
}
