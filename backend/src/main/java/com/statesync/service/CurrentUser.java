package com.statesync.service;

import com.statesync.domain.User;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

@Component
public class CurrentUser {
    public User require() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !(auth.getPrincipal() instanceof User user)) {
            throw new org.springframework.security.authentication.AuthenticationCredentialsNotFoundException("unauthenticated");
        }
        return user;
    }
}
