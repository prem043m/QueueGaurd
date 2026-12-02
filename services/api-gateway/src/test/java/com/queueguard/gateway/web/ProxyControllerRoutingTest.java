package com.queueguard.gateway.web;

import com.queueguard.gateway.net.AuditBuffer;
import com.queueguard.gateway.net.ProxyClient;
import com.queueguard.gateway.net.ProxyClient.ProxyResponse;
import com.queueguard.gateway.net.ProxyClient.Route;
import io.micrometer.tracing.Tracer;
import io.micrometer.tracing.propagation.Propagator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ProxyControllerRoutingTest {

    private ProxyClient proxy;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() throws Exception {
        proxy = spy(new ProxyClient(
                "http://auth",
                "http://queue",
                "http://worker",
                "http://ratelimit",
                "http://monitor",
                "http://qms",
                mock(Tracer.class),
                mock(Propagator.class)));
        doReturn(new ProxyResponse(200, "application/json", "{}".getBytes(), Map.of()))
                .when(proxy).forward(any(Route.class), anyString(), any(), any(byte[].class),
                        any(Map.class), any(Map.class));
        mockMvc = MockMvcBuilders.standaloneSetup(
                new ProxyController(proxy, mock(AuditBuffer.class))).build();
    }

    @Test
    void validV1RequestRoutesToQms() throws Exception {
        mockMvc.perform(get("/v1/organizations/mine"))
                .andExpect(status().isOk());

        ArgumentCaptor<Route> route = ArgumentCaptor.forClass(Route.class);
        verify(proxy).forward(route.capture(), anyString(), any(), any(byte[].class),
                any(Map.class), any(Map.class));
        assertEquals("queue-management-service", route.getValue().service());
        assertEquals("http://qms/v1/organizations/mine", route.getValue().targetUrl());
    }

    @Test
    void apiV1BusinessRequestPreservesQmsApiPrefix() throws Exception {
        mockMvc.perform(get("/api/v1/organizations/42/queues"))
                .andExpect(status().isOk());

        ArgumentCaptor<Route> route = ArgumentCaptor.forClass(Route.class);
        verify(proxy).forward(route.capture(), anyString(), any(), any(byte[].class),
                any(Map.class), any(Map.class));
        assertEquals("queue-management-service", route.getValue().service());
        assertEquals("http://qms/api/v1/organizations/42/queues", route.getValue().targetUrl());
    }

    @Test
    void existingApiAndMonitorRoutesRemainRouted() throws Exception {
        mockMvc.perform(get("/api/queues/orders"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/monitor/status"))
                .andExpect(status().isOk());

        ArgumentCaptor<Route> route = ArgumentCaptor.forClass(Route.class);
        verify(proxy, org.mockito.Mockito.times(2)).forward(route.capture(), anyString(), any(),
                any(byte[].class), any(Map.class), any(Map.class));
        assertEquals("queue-service", route.getAllValues().get(0).service());
        assertEquals("http://queue/queues/orders", route.getAllValues().get(0).targetUrl());
        assertEquals("monitor-service", route.getAllValues().get(1).service());
        assertEquals("http://monitor/monitor/status", route.getAllValues().get(1).targetUrl());
    }
}
