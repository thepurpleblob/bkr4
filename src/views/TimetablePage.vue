<template>
    <h1 class="text-center text-4xl font-bold text-heading">TIMETABLE</h1>
    <div class="text-center text-xl my-5 font-semibold">Click on a coloured square to see the full timetable for that day.</div>
    <div v-if="singlemonth && year">
        <p v-if="monthlistLoading" role="status" class="text-center">Loading timetable...</p>
        <p v-else-if="monthlistError" role="alert" class="text-center">The timetable is temporarily unavailable. Please try again later.</p>
        <p v-else-if="monthlist.length === 0" class="text-center">There are currently no upcoming running days scheduled.</p>
        <MonthBlock v-else :year="year" :month="monthnow" :single="true" @eventclick="event_clicked" @monthup="monthup" @monthdown="monthdown"></MonthBlock>
    </div>
    <div v-if="year && !singlemonth" class="mt-2 container">
        <p v-if="monthlistLoading" role="status" class="text-center">Loading timetable...</p>
        <p v-else-if="monthlistError" role="alert" class="text-center">The timetable is temporarily unavailable. Please try again later.</p>
        <p v-else-if="monthlist.length === 0" class="text-center">There are currently no upcoming running days scheduled.</p>
        <div v-else class="grid grid-cols-2 lg:grid-cols-3 gap-4">
            <MonthBlock v-for="month in monthlist" :key="`${month.year}-${month.month}`" :year="month.year" :month="month.month" :single="false" @eventclick="event_clicked"></MonthBlock>
        </div>
    </div>

    <TimetableModal :show="showmodal" :id="timetableid" :title="itemtitle" :single="singlemonth" :color="color" :inpast="dateinpast" @close="showmodal = false"></TimetableModal>
</template>

<script setup>
    import { ref, onMounted, computed } from 'vue';
    import { useWindowSize } from '@vueuse/core';
    import ky from 'ky';
    import MonthBlock from '../components/MonthBlock.vue';
    import TimetableModal from '../flowbite/TimetableModal.vue';

    const year = ref(0);
    const monthnow = ref(0);
    const showmodal = ref(false);
    const timetableid = ref(0);
    const color = ref('');
    const itemtitle = ref('');
    const { width, height } = useWindowSize();
    const monthlist = ref([]);
    const monthlistLoading = ref(true);
    const monthlistError = ref(false);
    const dateinpast = ref(false);

    const singlemonth = computed(() => {
        return width.value < 500;
    });

    function monthup() {
        const lastMonth = monthlist.value[monthlist.value.length - 1];
        if (!lastMonth || year.value > lastMonth.year ||
            (year.value === lastMonth.year && monthnow.value >= lastMonth.month)) return;
        monthnow.value++;
        if (monthnow.value == 12) {
            year.value++;
            monthnow.value = 0;
        }
    }

    function monthdown() {
        monthnow.value--;
        if (monthnow.value == -1) {
            year.value--;
            monthnow.value = 11;
        }
    }

    function event_clicked(item) {
        timetableid.value = item.Timetable;
        color.value = item.Color;
        itemtitle.value = item.Title;

        // Check if selected date is in the past (no booking)
        const now = Date.now();
        const selectdate = Date.parse(item.date);
        dateinpast.value = now > selectdate;

        showmodal.value = true;
    }


    function formatDate(date) {
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    }

    async function loadMonthlist(today) {
        const lastDay = new Date(year.value, monthnow.value + 12, 0);
        const endDate = formatDate(lastDay);
        const filter = {
            date: {
                _gte: today,
                _lte: endDate,
            },
        };
        const endpoint = import.meta.env.VITE_CMS_ENDPOINT;

        try {
            const result = await ky.get(endpoint + '/items/Calendar', {
                searchParams: {
                    limit: '-1',
                    filter: JSON.stringify(filter),
                },
            }).json();
            if (!Array.isArray(result?.data)) throw new Error('Invalid timetable response');

            let lastMonthWithRunningDays = '';
            for (const item of result.data) {
                if (typeof item?.date !== 'string') continue;
                const date = item.date.slice(0, 10);
                if (date < today || date > endDate || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
                const month = date.slice(0, 7);
                if (month > lastMonthWithRunningDays) lastMonthWithRunningDays = month;
            }

            const months = Array.from({length: 12}, (_, index) => {
                const monthDate = new Date(year.value, monthnow.value + index, 1);
                return {year: monthDate.getFullYear(), month: monthDate.getMonth()};
            });
            const lastMonthIndex = months.findIndex(month =>
                `${month.year}-${String(month.month + 1).padStart(2, '0')}` === lastMonthWithRunningDays
            );
            monthlist.value = lastMonthIndex < 0 ? [] : months.slice(0, lastMonthIndex + 1);
        } catch (error) {
            console.error('Unable to load timetable months:', error);
            monthlistError.value = true;
        } finally {
            monthlistLoading.value = false;
        }
    }

    onMounted(() => {
        const date = new Date;
        year.value = date.getFullYear();
        monthnow.value = date.getMonth();
        loadMonthlist(formatDate(date));
    })



</script>