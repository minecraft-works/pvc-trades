Feature: Shop Tooltip
  As a player arriving at a shop
  I want to see what I need to buy there
  So that I don't forget any items

  The tooltip opens when the player comes within 100 blocks of a shop in
  the route and hides itself after 4 seconds. The Enchanted Items Shop at
  (50, 50) sells two trades.

  Background:
    Given the app is loaded with shops in the overworld and a controllable clock
    And I have both trades of the shop at (50, 50) in my cart

  @tooltip @arrival
  Scenario: Tooltip lists the shopping list when entering the shop area
    Given I am navigating as "TestPlayer" far from the shop
    When the player enters the area of the shop at (50, 50)
    Then the shop tooltip should list 2 items
    And the shop tooltip should list "Diamond Sword"

  @tooltip @arrival
  Scenario: Tooltip shows only uncompleted items
    Given 1 trade of the shop is marked complete
    And I am navigating as "TestPlayer" far from the shop
    When the player enters the area of the shop at (50, 50)
    Then the shop tooltip should list 1 item

  @tooltip @auto-hide
  Scenario: Tooltip auto-hides after 4 seconds
    Given I am navigating as "TestPlayer" far from the shop
    And the clock is paused
    When the player enters the area of the shop at (50, 50) on the next poll
    And 3900 milliseconds pass
    Then the shop tooltip is visible
    When 200 milliseconds pass
    Then the shop tooltip should be hidden

  @tooltip @area
  Scenario: Tooltip only shows once per shop entry
    Given I am navigating as "TestPlayer" far from the shop
    And the player enters the area of the shop at (50, 50)
    And the shop tooltip is visible
    And 4 seconds pass
    When the player moves within the area of the shop at (50, 50)
    Then the shop tooltip should be hidden

  @tooltip @leaving
  Scenario: Re-entering the shop area shows the tooltip again
    Given I am navigating as "TestPlayer" far from the shop
    And the player enters the area of the shop at (50, 50)
    And the shop tooltip is visible
    And 4 seconds pass
    When the player leaves the shop area
    And the player enters the area of the shop at (50, 50)
    Then the shop tooltip is visible
