<?php

require_once __DIR__ . '/santa-availability.php';

const BLACKBUN_DATES = ['2026-12-30', '2026-12-31', '2027-01-02', '2027-01-03'];
const BLACKBUN_STANDARD_EVENT_IDS = [31384];
const BLACKBUN_DINING_EVENT_IDS = [47426, 47425, 53693];
const BLACKBUN_EVENT_TIMES = [
    47426 => ['10:30'],
    47425 => ['12:30', '14:30'],
    53693 => ['14:30'],
    31384 => ['10:30', '12:30', '14:30'],
];

function buildBlackbunAvailability(array $sessionsByEvent, string $updatedAt): array
{
    $buildSchedule = static function (array $eventIds, string $name) use ($sessionsByEvent, $updatedAt): array {
        $schedule = buildSantaAvailability(
            array_intersect_key($sessionsByEvent, array_flip($eventIds)),
            $updatedAt,
            BLACKBUN_DATES[0],
            BLACKBUN_DATES[3],
            BLACKBUN_DATES,
            array_intersect_key(BLACKBUN_EVENT_TIMES, array_flip($eventIds)),
            "Black Bun $name"
        );
        return ['times' => $schedule['times'], 'dates' => $schedule['dates']];
    };

    return [
        'updatedAt' => $updatedAt,
        'standard' => $buildSchedule(BLACKBUN_STANDARD_EVENT_IDS, 'Standard tickets'),
        'dining' => $buildSchedule(BLACKBUN_DINING_EVENT_IDS, 'Dining experience'),
    ];
}

function blackbunAvailability(): array
{
    return cachedSantaAvailability(sys_get_temp_dir() . '/blackbun-availability-v2.json', function () {
        $key = file_get_contents('/var/lib/digitickets/api-key');
        if ($key === false || trim($key) === '') throw new RuntimeException('DigiTickets API key is missing.');
        $sessions = [];
        foreach (array_keys(BLACKBUN_EVENT_TIMES) as $eventId) {
            $sessions[$eventId] = fetchSantaSessions($eventId, trim($key), BLACKBUN_DATES[0], BLACKBUN_DATES[3]);
        }
        return buildBlackbunAvailability($sessions, gmdate('c'));
    }, 'Black Bun');
}
